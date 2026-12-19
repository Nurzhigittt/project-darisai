from __future__ import annotations

import asyncio
import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from uuid import UUID

import httpx
import pytest
from app.axiom.embeddings import EmbeddingError
from app.axiom.models import DocumentCitation
from app.context import AppContext
from app.materials.types import Extraction
from app.materials.worker import HEARTBEAT_KEY

from tests.conftest import TEST_DATABASE_URL, TEST_REDIS_URL, login
from tests.integration.test_axiom_documents import (
    PAGE_ONE_QUERY,
    bearer,
    ended_lecture,
    first_moment,
    mcq_turn,
)
from tests.integration.test_axiom_documents import (
    new_lecture as create_lecture,
)
from tests.support.materials import (
    FakeExtractor,
    blank_pdf,
    encrypted_pdf,
    fast_worker,
    install_extractor,
    pdf_fixture,
)

AppPair = tuple[httpx.AsyncClient, AppContext]
LECTURE_PDF = "lecture-ru-kk-en.pdf"


async def new_lecture(client: httpx.AsyncClient, token: str) -> str:
    return (await create_lecture(client, token))["lecture_id"]


async def upload(
    client: httpx.AsyncClient, token: str, lecture_id: str, data: bytes
) -> httpx.Response:
    return await client.post(
        f"/api/v1/lectures/{lecture_id}/materials",
        headers=bearer(token),
        files={"file": ("lecture.pdf", data, "application/pdf")},
    )


async def get_material(client: httpx.AsyncClient, token: str, material_id: str) -> httpx.Response:
    return await client.get(f"/api/v1/materials/{material_id}", headers=bearer(token))


async def drain(ctx: AppContext) -> None:
    while await ctx.materials_worker.run_once():
        pass


async def upload_and_process(
    client: httpx.AsyncClient, ctx: AppContext, token: str, lecture_id: str, data: bytes
) -> dict[str, object]:
    created = await upload(client, token, lecture_id, data)
    assert created.status_code in {200, 202}, created.text
    await drain(ctx)
    polled = await get_material(client, token, created.json()["id"])
    assert polled.status_code == 200, polled.text
    body: dict[str, object] = polled.json()
    return body


async def fragment_ids(ctx: AppContext, material_id: str) -> set[UUID]:
    rows = await ctx.db.fetch(
        "SELECT id FROM transcript_segments WHERE material_id = $1", UUID(material_id)
    )
    return {row["id"] for row in rows}


async def test_pdf_flow_upload_to_cited_replay_turn(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id, headers = await ended_lecture(client, token)

    created = await upload(client, token, lecture_id, pdf_fixture(LECTURE_PDF))
    assert created.status_code == 202, created.text
    material_id = created.json()["id"]
    assert await ctx.materials_worker.run_once() is True
    polled = (await get_material(client, token, material_id)).json()

    assert polled["status"] == "completed"
    assert polled["fragment_count"] > 0
    pages = {
        row["id"]: (row["page"], row["text"])
        for row in await ctx.db.fetch(
            "SELECT id, page, text FROM transcript_segments WHERE material_id = $1",
            UUID(material_id),
        )
    }
    assert pages
    moment_id = await first_moment(client, lecture_id, headers)

    turn = (await mcq_turn(client, lecture_id, headers, moment_id, PAGE_ONE_QUERY)).turn

    documents = [c for c in turn.citations if isinstance(c, DocumentCitation)]
    assert documents, turn.citations
    for citation in documents:
        assert str(citation.material_id) == material_id
        assert 1 <= citation.page <= 4
        page, text = pages[citation.segment_id]
        assert citation.page == page
        assert citation.quote in text


def truncated() -> bytes:
    data = pdf_fixture(LECTURE_PDF)
    return data[: len(data) // 3]


FAILURE_CASES = [
    pytest.param(truncated, "failed", "PDF_UNREADABLE", [], id="truncated"),
    pytest.param(
        lambda: encrypted_pdf(user_password="user-secret"),
        "failed",
        "PDF_ENCRYPTED",
        [],
        id="user-password",
    ),
    pytest.param(
        lambda: pdf_fixture("scanned-image-only.pdf"), "failed", "PDF_NO_TEXT", [], id="scanned"
    ),
    pytest.param(
        lambda: blank_pdf(501), "failed", "PDF_TOO_MANY_PAGES", [], id="too-many-pages"
    ),
    pytest.param(
        lambda: pdf_fixture("partial-pages.pdf"),
        "completed",
        None,
        [{"code": "PDF_EMPTY_PAGES", "pages": [2]}, {"code": "PDF_UNREADABLE_PAGES", "pages": [4]}],
        id="partial-pages",
    ),
    pytest.param(encrypted_pdf, "completed", None, [], id="aes-owner-only"),
]


@pytest.mark.parametrize(("make_pdf", "status", "error_code", "warnings"), FAILURE_CASES)
async def test_failure_modes_end_in_specific_codes(
    async_app: AppPair,
    make_pdf: object,
    status: str,
    error_code: str | None,
    warnings: list[dict[str, object]],
) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    assert callable(make_pdf)
    created = await upload(client, token, lecture_id, make_pdf())
    assert created.status_code == 202, created.text

    assert await ctx.materials_worker.run_once() is True

    body = (await get_material(client, token, created.json()["id"])).json()
    assert body["status"] == status
    assert body["error_code"] == error_code
    assert body["warnings"] == warnings


async def test_deleted_while_processing_leaves_nothing(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    extractor = FakeExtractor(script=[Extraction(fragments=())])
    extractor.release = asyncio.Event()
    install_extractor(ctx, extractor)
    created = await upload(client, token, lecture_id, pdf_fixture(LECTURE_PDF))
    material_id = created.json()["id"]
    storage_key = await ctx.db.fetchval(
        "SELECT storage_key FROM materials WHERE id = $1", UUID(material_id)
    )
    original = Path(ctx.settings.materials_dir) / f"{storage_key}.bin"
    running = asyncio.create_task(fast_worker(ctx).run_once())
    try:
        await asyncio.wait_for(extractor.started.wait(), timeout=5)

        deleted = await client.delete(f"/api/v1/materials/{material_id}", headers=bearer(token))
        # The lease check notices the missing row and ends the attempt.
        assert await asyncio.wait_for(running, timeout=5) is True
    finally:
        assert extractor.release is not None
        extractor.release.set()
        if not running.done():
            running.cancel()
            await asyncio.gather(running, return_exceptions=True)

    assert deleted.status_code == 204
    assert (await get_material(client, token, material_id)).status_code == 404
    assert await fragment_ids(ctx, material_id) == set()
    assert not original.exists()
    assert not [p for p in Path(ctx.settings.materials_dir).rglob("*.bin")]


async def test_same_file_twice_and_after_purge_never_duplicates_fragments(
    async_app: AppPair,
) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    data = pdf_fixture(LECTURE_PDF)
    first = await upload_and_process(client, ctx, token, lecture_id, data)
    material_id = str(first["id"])
    before = await fragment_ids(ctx, material_id)
    assert before and len(before) == first["fragment_count"]

    again = await upload(client, token, lecture_id, data)
    await drain(ctx)
    assert again.status_code == 200
    assert again.json()["id"] == material_id
    assert await fragment_ids(ctx, material_id) == before

    await ctx.db.execute(
        "UPDATE materials SET finished_at = now() - interval '25 hours' WHERE id = $1",
        UUID(material_id),
    )
    await ctx.materials.purge_expired()
    purged = (await get_material(client, token, material_id)).json()
    assert purged["original_available"] is False
    resubmitted = await upload(client, token, lecture_id, data)
    await drain(ctx)

    assert resubmitted.json()["id"] == material_id
    assert await fragment_ids(ctx, material_id) == before
    count = await ctx.db.fetchval("SELECT count(*) FROM materials WHERE lecture_id = $1",
                                  UUID(lecture_id))
    assert count == 1


async def test_restart_replaces_fragments_with_new_ids(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    first = await upload_and_process(client, ctx, token, lecture_id, pdf_fixture(LECTURE_PDF))
    material_id = str(first["id"])
    before = await fragment_ids(ctx, material_id)
    assert before

    restarted = await client.post(
        f"/api/v1/materials/{material_id}/retry", headers=bearer(token), json={"restart": True}
    )
    assert restarted.status_code == 202, restarted.text
    assert await fragment_ids(ctx, material_id) == before  # kept until replaced
    await drain(ctx)

    after = await fragment_ids(ctx, material_id)
    body = (await get_material(client, token, material_id)).json()
    assert body["status"] == "completed"
    assert len(after) == len(before)
    assert not after & before


async def test_embedding_outage_completes_degraded_and_is_still_searchable(
    async_app: AppPair, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, ctx = async_app

    async def down(*_args: object, **_kwargs: object) -> list[list[float]]:
        raise EmbeddingError("embedding backend is down")

    monkeypatch.setattr(ctx.embeddings, "embed_passages", down)
    monkeypatch.setattr(ctx.embeddings, "embed_query", down)
    token = await login(client)
    lecture_id, headers = await ended_lecture(client, token)

    body = await upload_and_process(client, ctx, token, lecture_id, pdf_fixture(LECTURE_PDF))

    assert body["status"] == "completed"
    assert body["degraded"] is True
    warnings = body["warnings"]
    assert isinstance(warnings, list)
    assert {"code": "EMBEDDINGS_UNAVAILABLE", "pages": []} in warnings
    moment_id = await first_moment(client, lecture_id, headers)

    turn = (await mcq_turn(client, lecture_id, headers, moment_id, PAGE_ONE_QUERY)).turn

    documents = [c for c in turn.citations if isinstance(c, DocumentCitation)]
    assert documents, turn.citations
    assert all(str(c.material_id) == body["id"] for c in documents)


def worker_environment(ctx: AppContext) -> dict[str, str]:
    """The child's environment: the test stores and nothing else from the developer's shell."""
    environment = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": os.environ.get("HOME", ""),
        "PYTHONPATH": os.pathsep.join(sys.path),
        "ENVIRONMENT": "test",
        "DATABASE_URL": TEST_DATABASE_URL,
        "REDIS_URL": TEST_REDIS_URL,
        "AXIOM_EMBEDDING_PROVIDER": "fake",
        "AXIOM_EMBEDDING_PREWARM": "false",
        "MATERIALS_DIR": ctx.settings.materials_dir,
        "LOG_LEVEL": "INFO",
    }
    # Python's asyncio Windows selector needs SYSTEMROOT/WINDIR at import time.
    for name in ("SYSTEMROOT", "WINDIR"):
        if value := os.environ.get(name):
            environment[name] = value
    return environment


async def test_worker_process_end_to_end(async_app: AppPair, tmp_path: Path) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    created = await upload(client, token, lecture_id, pdf_fixture(LECTURE_PDF))
    assert created.status_code == 202, created.text
    material_id = created.json()["id"]
    await ctx.redis.client.delete(HEARTBEAT_KEY)
    backend = Path(__file__).resolve().parents[2]
    log = (tmp_path / "worker.log").open("wb")
    process = subprocess.Popen(  # noqa: S603, ASYNC220
        [sys.executable, "-m", "app.worker"],
        env=worker_environment(ctx),
        cwd=backend,
        stdout=log,
        stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0,
    )
    try:
        deadline = time.monotonic() + 15
        status = ""
        while time.monotonic() < deadline and process.poll() is None:
            status = (await get_material(client, token, material_id)).json()["status"]
            if status in {"completed", "failed"}:
                break
            await asyncio.sleep(0.2)
        assert status == "completed", (status, (tmp_path / "worker.log").read_text()[-2000:])
        assert process.poll() is None
        assert await ctx.redis.client.exists(HEARTBEAT_KEY) == 1

        process.send_signal(
            signal.CTRL_BREAK_EVENT if os.name == "nt" else signal.SIGTERM
        )
        grace = ctx.settings.materials_shutdown_grace_seconds
        exit_code = await asyncio.to_thread(process.wait, grace + 5)
        assert exit_code == 0
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        log.close()
