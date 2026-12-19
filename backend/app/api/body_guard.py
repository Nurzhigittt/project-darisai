from __future__ import annotations

import re

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.errors import error_payload

_UUID = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
_MULTIPART_OVERHEAD = 1024 * 1024


class RequestBodyLimitGuard:
    """Bound JSON and audio bodies before FastAPI parses or buffers them.

    Material uploads are deliberately excluded: `UploadSizeGuard` checks their
    bearer token, declared length and hourly limit before a single body byte
    is read.
    """

    def __init__(
        self,
        app: ASGIApp,
        *,
        api_prefix: str = "/api/v1",
        default_max_bytes: int = 65_536,
        audio_max_bytes: int = 27_262_976,
    ) -> None:
        self._app = app
        self._default_max_bytes = default_max_bytes
        prefix = re.escape(api_prefix.rstrip("/"))
        self._upload_path = re.compile(rf"^{prefix}/lectures/{_UUID}/materials$")
        self._audio_path = re.compile(rf"^{prefix}/lectures/{_UUID}/audio-chunks$")
        self._audio_max_bytes = audio_max_bytes

    @staticmethod
    async def _reject(scope: Scope, receive: Receive, send: Send, status: int, code: str) -> None:
        response = JSONResponse(
            status_code=status,
            content=error_payload(code, "The request body is too large.", Request(scope)),
        )
        await response(scope, receive, send)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") not in {"POST", "PUT", "PATCH"}:
            await self._app(scope, receive, send)
            return
        path = str(scope.get("path", ""))
        if self._upload_path.match(path):
            await self._app(scope, receive, send)
            return
        limit = self._audio_max_bytes if self._audio_path.match(path) else self._default_max_bytes
        headers = {
            name.decode("latin-1").lower(): value.decode("latin-1").strip()
            for name, value in scope.get("headers", [])
        }
        declared = headers.get("content-length")
        if declared is not None:
            if not declared.isdigit():
                response = JSONResponse(
                    status_code=400,
                    content=error_payload(
                        "BAD_REQUEST", "The Content-Length header is invalid.", Request(scope)
                    ),
                )
                await response(scope, receive, send)
                return
            if int(declared) > limit:
                await self._reject(scope, receive, send, 413, "REQUEST_TOO_LARGE")
                return
        chunks: list[bytes] = []
        total = 0
        while True:
            message: Message = await receive()
            if message["type"] == "http.disconnect":
                return
            if message["type"] != "http.request":
                continue
            body = message.get("body", b"")
            total += len(body)
            if total > limit:
                await self._reject(scope, receive, send, 413, "REQUEST_TOO_LARGE")
                return
            chunks.append(body)
            if not message.get("more_body", False):
                break
        buffered = b"".join(chunks)
        delivered = False

        async def replay_receive() -> Message:
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": buffered, "more_body": False}
            return await receive()

        await self._app(scope, replay_receive, send)
