from __future__ import annotations

import re

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.api.deps import professor_claims_from_header
from app.context import AppContext
from app.errors import AppError, error_payload

_UPLOAD_PATH = re.compile(
    r"^/api/v1/lectures/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/materials$"
)
_MULTIPART_OVERHEAD = 1024 * 1024


class UploadSizeGuard:
    """Rejects bad material uploads from the headers alone, before any body byte is read."""

    def __init__(self, app: ASGIApp, *, api_prefix: str = "/api/v1") -> None:
        self._app = app
        prefix = re.escape(api_prefix.rstrip("/"))
        self._upload_path = re.compile(
            rf"^{prefix}/lectures/[0-9a-fA-F]{{8}}-[0-9a-fA-F]{{4}}-[0-9a-fA-F]{{4}}-"
            r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/materials$"
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or scope["method"] != "POST"
            or not self._upload_path.match(scope["path"])
        ):
            await self._app(scope, receive, send)
            return
        ctx: AppContext | None = getattr(scope["app"].state, "ctx", None)
        if ctx is None:
            await self._app(scope, receive, send)
            return
        try:
            await self._check(scope, ctx)
        except AppError as error:
            response = JSONResponse(
                status_code=error.status_code,
                content=error_payload(error.code, error.message, Request(scope)),
                headers=error.headers,
            )
            await response(scope, receive, send)
            return
        await self._app(scope, receive, send)

    @staticmethod
    async def _check(scope: Scope, ctx: AppContext) -> None:
        headers = {name.decode("latin-1"): value.decode("latin-1") for name, value in scope["headers"]}
        claims = professor_claims_from_header(ctx, headers.get("authorization"))
        declared = headers.get("content-length")
        if declared is None:
            raise AppError(411, "LENGTH_REQUIRED", "A Content-Length header is required.")
        if not declared.isdigit():
            raise AppError(400, "BAD_REQUEST", "The Content-Length header is invalid.")
        if int(declared) > ctx.materials.max_upload_bytes + _MULTIPART_OVERHEAD:
            raise AppError(413, "MATERIAL_TOO_LARGE", "The file is too large.")
        await ctx.rate_limiter.enforce_upload(claims.professor_id)
