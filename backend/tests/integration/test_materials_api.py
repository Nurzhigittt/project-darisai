from __future__ import annotations

import asyncio
import logging
import time
import uuid
from pathlib import Path

import httpx
import pytest
from app.context import AppContext
from app.materials.worker import HEARTBEAT_KEY
from app.observability import JsonFormatter
from app.security import hash_invite_code
from pytest import LogCaptureFixture

from tests.conftest import login, running_app
from tests.support.materials import pdf_fixture

AppPair = tuple[httpx.AsyncClient, AppContext]


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def new_lecture(client: httpx.AsyncClient, token: str) -> str:
    courses = await client.get("/api/v1/courses", headers=bearer(token))
    response = await client.post(
        "/api/v1/lectures",
        headers=bearer(token),
        json={"course_id": courses.json()[0]["id"], "title": "Materials", "language": "en"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["lecture_id"])


async def upload(
    client: httpx.AsyncClient,
    token: str | None,
    lecture_id: str,
    data: bytes,
    name: str = "lecture.pdf",
    **form: str,
) -> httpx.Response:
    return await client.post(
        f"/api/v1/lectures/{lecture_id}/materials",
        headers=bearer(token) if token else {},
        files={"file": (name, data, "application/pdf")},
        data=form,
    )


async def test_upload_returns_202_with_the_task_id_and_state(async_app: AppPair) -> None:
    client, _ = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    data = pdf_fixture("lecture-ru-kk-en.pdf")

    first = await upload(client, token, lecture_id, data)
    again = await upload(client, token, lecture_id, data)

    assert first.status_code == 202, first.text
    body = first.json()
    assert (body["status"], body["kind"]) == ("uploaded", "pdf")
    assert again.status_code == 200
    assert again.json()["id"] == body["id"]


async def test_upload_then_worker_then_poll_shows_completed(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    created = await upload(client, token, lecture_id, pdf_fixture("lecture-ru-kk-en.pdf"))

    assert await ctx.materials_worker.run_once() is True

    polled = await client.get(f"/api/v1/materials/{created.json()['id']}", headers=bearer(token))
    body = polled.json()
    assert body["status"] == "completed"
    assert body["fragment_count"] > 0
    assert body["page_count"] == 4
    assert body["progress"] is None


async def test_list_returns_materials_and_worker_indicator(async_app: AppPair) -> None:
    client, ctx = async_app
    await ctx.redis.client.delete("daris:worker:heartbeat")
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    await upload(client, token, lecture_id, pdf_fixture("lecture-ru-kk-en.pdf"))
    url = f"/api/v1/lectures/{lecture_id}/materials"

    before = (await client.get(url, headers=bearer(token))).json()
    await ctx.materials_worker.run_once()
    after = (await client.get(url, headers=bearer(token))).json()

    assert len(before["materials"]) == 1
    assert before["worker"] == "unavailable"
    assert after["worker"] == "ok"
    assert after["materials"][0]["status"] == "completed"


async def test_upload_rejections(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    await ctx.db.execute(
        "INSERT INTO professors (name, invite_code_hash) VALUES ('Other', $1) "
        "ON CONFLICT (invite_code_hash) DO NOTHING",
        hash_invite_code(ctx.settings, "SECOND-INVITE-CODE"),
    )
    other = await login(client, "SECOND-INVITE-CODE")
    pdf = pdf_fixture("lecture-ru-kk-en.pdf")

    text = await upload(client, token, lecture_id, b"just some text", "x.pdf")
    empty = await upload(client, token, lecture_id, b"")
    foreign = await upload(client, other, lecture_id, pdf)
    anonymous = await upload(client, None, lecture_id, pdf)
    bad_language = await upload(client, token, lecture_id, pdf, language="xx")

    assert (text.status_code, text.json()["error"]["code"]) == (415, "UNSUPPORTED_MATERIAL")
    assert (empty.status_code, empty.json()["error"]["code"]) == (422, "MATERIAL_EMPTY")
    assert foreign.status_code == 404
    assert anonymous.status_code == 401
    assert bad_language.status_code == 422


async def test_retry_and_delete_endpoints(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    broken = await upload(client, token, lecture_id, b"%PDF-1.4\nnot really a pdf")
    good = await upload(client, token, lecture_id, pdf_fixture("lecture-ru-kk-en.pdf"))
    broken_id, good_id = broken.json()["id"], good.json()["id"]
    while await ctx.materials_worker.run_once():
        pass

    failed = (await client.get(f"/api/v1/materials/{broken_id}", headers=bearer(token))).json()
    retried = await client.post(
        f"/api/v1/materials/{broken_id}/retry", headers=bearer(token), json={}
    )
    conflict = await client.post(
        f"/api/v1/materials/{good_id}/retry", headers=bearer(token), json={}
    )
    deleted = await client.delete(f"/api/v1/materials/{broken_id}", headers=bearer(token))
    gone = await client.get(f"/api/v1/materials/{broken_id}", headers=bearer(token))

    assert failed["status"] == "failed"
    assert retried.status_code == 202
    assert retried.json()["status"] == "uploaded"
    assert conflict.status_code == 409
    assert deleted.status_code == 204
    assert gone.status_code == 404


async def test_embedded_mode_processes_without_manual_driving(
    tmp_path: Path, reset_infrastructure: None
) -> None:
    before = asyncio.all_tasks()
    async with running_app(tmp_path, materials_worker_mode="embedded") as (client, _):
        token = await login(client)
        lecture_id = await new_lecture(client, token)
        created = await upload(client, token, lecture_id, pdf_fixture("lecture-ru-kk-en.pdf"))
        url = f"/api/v1/materials/{created.json()['id']}"
        deadline = time.monotonic() + 15
        status = ""
        while time.monotonic() < deadline:
            status = (await client.get(url, headers=bearer(token))).json()["status"]
            if status == "completed":
                break
            await asyncio.sleep(0.2)
        assert status == "completed"

    leftover = [
        task
        for task in asyncio.all_tasks() - before
        if not task.done() and task is not asyncio.current_task()
    ]
    assert leftover == []


async def test_sentinel_file_name_never_reaches_logs(
    async_app: AppPair, caplog: LogCaptureFixture
) -> None:
    client, ctx = async_app
    sentinel = f"SENTINEL-{uuid.uuid4().hex}"
    caplog.set_level(logging.DEBUG)
    token = await login(client)
    lecture_id = await new_lecture(client, token)

    created = await upload(
        client, token, lecture_id, pdf_fixture("lecture-ru-kk-en.pdf"), f"{sentinel}.pdf"
    )
    await ctx.materials_worker.run_once()
    listed = await client.get(f"/api/v1/lectures/{lecture_id}/materials", headers=bearer(token))
    fetched = await client.get(f"/api/v1/materials/{created.json()['id']}", headers=bearer(token))

    assert sentinel in fetched.text and sentinel in listed.text
    formatter = JsonFormatter()
    rendered = "\n".join(formatter.format(record) for record in caplog.records)
    assert "material_claimed" in rendered
    assert sentinel not in rendered


async def test_status_reports_the_materials_worker_component(async_app: AppPair) -> None:
    client, ctx = async_app
    await ctx.redis.client.delete(HEARTBEAT_KEY)  # earlier tests' beats outlive their app

    async def worker_component() -> dict[str, str]:
        body = (await client.get("/api/v1/status")).json()
        return next(c for c in body["components"] if c["name"] == "Materials worker")

    before = await worker_component()
    assert before["status"] == "unavailable"
    assert "No worker heartbeat" in before["detail"]

    await ctx.materials_worker.run_once()

    assert (await worker_component())["status"] == "available"


async def test_metrics_expose_material_counters_and_queue_depth(async_app: AppPair) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    await upload(client, token, lecture_id, pdf_fixture("lecture-ru-kk-en.pdf"))

    waiting = (await client.get("/api/v1/metrics")).text
    assert await ctx.materials_worker.run_once() is True
    done = (await client.get("/api/v1/metrics")).text

    assert "daris_materials_queue_depth 1.0" in waiting
    assert "daris_materials_queue_depth 0.0" in done
    assert 'daris_materials_total{kind="pdf",outcome="completed"}' in done


async def test_metrics_survive_a_failing_queue_depth_query(
    async_app: AppPair, monkeypatch: pytest.MonkeyPatch, caplog: LogCaptureFixture
) -> None:
    client, ctx = async_app
    token = await login(client)
    lecture_id = await new_lecture(client, token)
    await upload(client, token, lecture_id, pdf_fixture("lecture-ru-kk-en.pdf"))
    assert "daris_materials_queue_depth 1.0" in (await client.get("/api/v1/metrics")).text
    secret = f"SENTINEL-{uuid.uuid4().hex}"

    async def broken(*args: object, **kwargs: object) -> object:
        raise RuntimeError(secret)

    monkeypatch.setattr(ctx.db, "fetchval", broken)
    caplog.set_level(logging.DEBUG)
    response = await client.get("/api/v1/metrics")

    assert response.status_code == 200
    assert "daris_materials_queue_depth 1.0" in response.text
    formatter = JsonFormatter()
    rendered = "\n".join(formatter.format(record) for record in caplog.records)
    assert "RuntimeError" in rendered
    assert secret not in rendered
