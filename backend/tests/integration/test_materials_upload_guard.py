from __future__ import annotations

import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
from app.context import AppContext

from tests.conftest import login, running_app
from tests.integration.test_materials_api import bearer, new_lecture, upload
from tests.support.materials import pdf_fixture

AppPair = tuple[httpx.AsyncClient, AppContext]
ORIGIN = "http://localhost:3000"
OVERHEAD = 1024 * 1024


LECTURE_PATH = "/api/v1/lectures/6f1f5f4e-0000-4000-8000-000000000000/materials"


async def raw_post(
    app: Any, headers: list[tuple[bytes, bytes]]
) -> tuple[int, dict[str, Any], dict[str, str]]:
    """Call the ASGI app with a `receive` that fails the test if the body is read."""
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        raise AssertionError("the body must not be read")

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": LECTURE_PATH,
        "raw_path": LECTURE_PATH.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [
            (b"host", b"api.test"),
            (b"content-type", b"multipart/form-data; boundary=x"),
            *headers,
        ],
        "client": ("127.0.0.1", 1),
        "server": ("api.test", 80),
    }
    await app(scope, receive, send)
    response_headers = {k.decode(): v.decode() for k, v in sent[0]["headers"]}
    return sent[0]["status"], json.loads(sent[1]["body"]), response_headers


async def test_unauthenticated_upload_is_rejected_before_the_body_is_read(
    async_app: AppPair,
) -> None:
    client, _ = async_app
    app = client._transport.app  # type: ignore[attr-defined]

    status, body, _ = await raw_post(app, [(b"content-length", b"10")])

    assert status == 401
    assert body["error"]["code"] == "UNAUTHORIZED"


async def test_oversized_upload_is_rejected_before_the_body_is_read(async_app: AppPair) -> None:
    client, ctx = async_app
    app = client._transport.app  # type: ignore[attr-defined]
    token = await login(client)
    length = str(ctx.materials.max_upload_bytes + OVERHEAD + 1).encode()

    status, body, _ = await raw_post(
        app, [(b"authorization", f"Bearer {token}".encode()), (b"content-length", length)]
    )

    assert status == 413
    assert body["error"]["code"] == "MATERIAL_TOO_LARGE"


async def test_rate_limited_upload_is_rejected_before_the_body_is_read(tmp_path: Path) -> None:
    async with running_app(tmp_path, rate_limit_upload_per_hour=1) as (client, ctx):
        app = client._transport.app  # type: ignore[attr-defined]
        token = await login(client)
        professor_id = ctx.codec.verify_professor_access(token).professor_id
        await ctx.redis.client.delete(f"daris:rl:upload:{professor_id}")
        headers = [(b"authorization", f"Bearer {token}".encode()), (b"content-length", b"10")]
        # The first call is admitted by the guard and then reads the body, which this
        # receive forbids; only the second call (over the limit) is asserted.
        await ctx.rate_limiter.enforce_upload(professor_id)

        status, body, response_headers = await raw_post(app, headers)

        assert status == 429
        assert body["error"]["code"] == "RATE_LIMITED"
        assert response_headers["retry-after"] == "3600"
        await ctx.redis.client.delete(f"daris:rl:upload:{professor_id}")


async def test_missing_content_length_is_411(async_app: AppPair) -> None:
    client, _ = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)

    async def body() -> AsyncIterator[bytes]:
        yield b"abc"

    response = await client.post(
        f"/api/v1/lectures/{lecture_id}/materials", headers=bearer(token), content=body()
    )

    assert response.status_code == 411
    assert response.json()["error"]["code"] == "LENGTH_REQUIRED"


async def test_oversized_declared_length_is_413_and_nothing_is_stored(
    async_app: AppPair,
) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    big = b"%PDF-" + b"0" * (ctx.materials.max_upload_bytes + OVERHEAD + 1)

    response = await upload(client, token, lecture_id, big)

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "MATERIAL_TOO_LARGE"
    assert await ctx.db.fetchval("SELECT count(*) FROM materials") == 0
    stored = list((Path(ctx.settings.materials_dir)).glob("*.bin"))
    assert stored == []


async def test_upload_at_the_limit_passes_the_guard(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    data = b"%PDF-" + b"0" * (ctx.materials.max_upload_bytes - 5)

    response = await upload(client, token, lecture_id, data)

    assert response.status_code not in {411, 413}


async def test_other_paths_use_the_general_body_guard(async_app: AppPair) -> None:
    client, _ = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)

    response = await client.post(
        f"/api/v1/lectures/{lecture_id}/transcript/import",
        headers=bearer(token),
        content=b"x" * (80 * 1024 * 1024),
    )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"


async def test_guard_rejection_carries_cors_headers_and_a_request_id(
    async_app: AppPair,
) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    big = b"%PDF-" + b"0" * (ctx.materials.max_upload_bytes + OVERHEAD + 1)

    response = await client.post(
        f"/api/v1/lectures/{lecture_id}/materials",
        headers={**bearer(token), "Origin": ORIGIN},
        files={"file": ("a.pdf", big, "application/pdf")},
    )

    assert response.status_code == 413
    assert response.headers["access-control-allow-origin"] == ORIGIN
    request_id = response.json()["error"]["request_id"]
    assert request_id
    assert response.headers["x-request-id"] == request_id


async def test_upload_endpoint_returns_429_after_the_hourly_limit(tmp_path: Path) -> None:
    async with running_app(tmp_path, rate_limit_upload_per_hour=2) as (client, ctx):
        token = await login(client)
        lecture_id = await new_lecture(client, token)
        professor_id = ctx.codec.verify_professor_access(token).professor_id
        await ctx.redis.client.delete(f"daris:rl:upload:{professor_id}")
        data = pdf_fixture("lecture-ru-kk-en.pdf")

        first = await upload(client, token, lecture_id, data)
        second = await upload(client, token, lecture_id, data)
        third = await upload(client, token, lecture_id, data)

        assert first.status_code in {200, 202}
        assert second.status_code in {200, 202}
        assert third.status_code == 429
        assert third.json()["error"]["code"] == "RATE_LIMITED"
        assert third.headers["retry-after"] == "3600"
        await ctx.redis.client.delete(f"daris:rl:upload:{professor_id}")
