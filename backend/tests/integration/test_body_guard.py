from __future__ import annotations

from pathlib import Path

from tests.conftest import running_app


async def test_oversized_json_is_rejected_before_the_handler(tmp_path: Path) -> None:
    async with running_app(tmp_path, request_body_max_bytes=1_024) as (http, _ctx):
        declared = await http.post(
            "/api/v1/auth/professor", json={"invite_code": "A" * 5_000}
        )
        assert declared.status_code == 413, declared.text
        assert declared.json()["error"]["code"] == "REQUEST_TOO_LARGE"

        async def stream() -> object:
            yield b'{"invite_code":"' + b"B" * 5_000 + b'"}'

        chunked = await http.post(
            "/api/v1/auth/professor",
            content=stream(),
            headers={"Content-Type": "application/json"},
        )
        assert chunked.status_code == 413, chunked.text
        assert chunked.json()["error"]["code"] == "REQUEST_TOO_LARGE"


async def test_body_guard_and_upload_guard_follow_a_custom_api_prefix(
    tmp_path: Path,
) -> None:
    async with running_app(
        tmp_path, api_v1_prefix="/custom/v1", request_body_max_bytes=1_024
    ) as (http, _ctx):
        oversized = await http.post(
            "/custom/v1/auth/professor", json={"invite_code": "A" * 5_000}
        )
        assert oversized.status_code == 413, oversized.text
        upload = await http.post(
            "/custom/v1/lectures/00000000-0000-4000-8000-000000000001/materials",
            files={"file": ("x.pdf", b"%PDF-1.4", "application/pdf")},
        )
        assert upload.status_code == 401, upload.text
        assert upload.json()["error"]["code"] == "UNAUTHORIZED"
