from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from app.config import Settings
from app.db import Database
from app.errors import AppError
from app.materials.types import (
    DraftFragment,
    Extraction,
    MaterialWarning,
    Page,
    PermanentError,
)
from app.materials.worker import MaterialWorker

from tests.conftest import LectureRef, make_settings
from tests.support.materials import (
    FakeExtractor,
    Stack,
    chunks,
    insert_fragment,
    insert_material,
    new_stack,
    pdf_fixture,
)

MakeLecture = Callable[..., Awaitable[LectureRef]]


def pages(*texts: str, warnings: tuple[MaterialWarning, ...] = ()) -> Extraction:
    return Extraction(
        tuple(DraftFragment(text, Page(index)) for index, text in enumerate(texts, start=1)),
        warnings,
    )


async def stored_material(
    stack: Stack, db: Database, lecture: LectureRef, **columns: object
) -> tuple[UUID, str]:
    stored = await stack.store.write(chunks(b"%PDF-1.7 data"), max_bytes=1024)
    material_id = await insert_material(
        db, lecture_id=lecture.id, storage_key=stored.key, **columns
    )
    return material_id, stored.key


async def row_of(db: Database, material_id: UUID) -> dict[str, object]:
    row = await db.fetchrow("SELECT * FROM materials WHERE id = $1", material_id)
    assert row is not None
    return dict(row)


async def fragment_ids(db: Database, material_id: UUID) -> list[UUID]:
    rows = await db.fetch(
        "SELECT id FROM transcript_segments WHERE material_id = $1 ORDER BY ordinal", material_id
    )
    return [row["id"] for row in rows]


async def age(db: Database, material_id: UUID, column: str, hours: int) -> None:
    assert column in {"finished_at", "created_at"}
    await db.execute(
        f"UPDATE materials SET {column} = now() - make_interval(hours => $2) WHERE id = $1",  # noqa: S608
        material_id,
        hours,
    )


async def submitted(stack: Stack, lecture: LectureRef) -> UUID:
    submission = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf_fixture("lecture-ru-kk-en.pdf")),
        filename="lecture.pdf",
    )
    return submission.material.id


async def test_retry_of_a_failed_material_resumes_from_its_checkpoint(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = FakeExtractor(script=[PermanentError("PDF_UNREADABLE"), pages("alpha", "beta")]
    )
    stack = new_stack(db, settings, tmp_path, extractor)
    lecture = await make_lecture()
    material_id = await submitted(stack, lecture)
    assert await stack.worker.run_once() is True
    failed = await row_of(db, material_id)
    assert failed["status"] == "failed"
    assert extractor.probe_calls == 1
    out = await stack.materials.retry(material_id=material_id, professor_id=lecture.professor_id)
    assert (out.status, out.step, out.error_code) == ("uploaded", None, None)
    assert await stack.worker.run_once() is True
    assert (await row_of(db, material_id))["status"] == "completed"
    assert extractor.probe_calls == 1


async def test_retry_with_restart_replaces_fragments_atomically(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = FakeExtractor(
        script=[
            pages("alpha", "beta", warnings=(MaterialWarning("EMPTY_PAGES"),)),
            pages("gamma", "delta"),
        ]
    )
    stack = new_stack(db, settings, tmp_path, extractor)
    lecture = await make_lecture()
    material_id = await submitted(stack, lecture)
    await stack.worker.run_once()
    before = await fragment_ids(db, material_id)
    assert len(before) == 2
    assert (await row_of(db, material_id))["warnings"] != []
    await stack.materials.retry(
        material_id=material_id, professor_id=lecture.professor_id, restart=True
    )
    assert await fragment_ids(db, material_id) == before  # kept until replaced
    assert (await row_of(db, material_id))["checkpoint"] == {}
    await stack.worker.run_once()
    after = await fragment_ids(db, material_id)
    assert len(after) == 2 and not set(after) & set(before)
    assert (await row_of(db, material_id))["warnings"] == []
    assert extractor.probe_calls == 2


async def test_failed_restart_keeps_the_previous_fragments(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = FakeExtractor(
        script=[pages("alpha", "beta"), PermanentError("PDF_UNREADABLE")]
    )
    stack = new_stack(db, settings, tmp_path, extractor)
    lecture = await make_lecture()
    material_id = await submitted(stack, lecture)
    await stack.worker.run_once()
    before = await fragment_ids(db, material_id)
    await stack.materials.retry(
        material_id=material_id, professor_id=lecture.professor_id, restart=True
    )
    await stack.worker.run_once()
    assert (await row_of(db, material_id))["status"] == "failed"
    assert await fragment_ids(db, material_id) == before


async def test_retry_rejections(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    other = await make_lecture()
    owner = lecture.professor_id
    for status in ("processing", "uploaded", "completed"):
        material_id, _ = await stored_material(stack, db, lecture, status=status)
        with pytest.raises(AppError) as info:
            await stack.materials.retry(material_id=material_id, professor_id=owner)
        assert (info.value.status_code, info.value.code) == (409, "MATERIAL_NOT_RETRYABLE")
    purged = await insert_material(db, lecture_id=lecture.id, status="failed", storage_key=None)
    with pytest.raises(AppError) as info:
        await stack.materials.retry(material_id=purged, professor_id=owner)
    assert (info.value.status_code, info.value.code) == (409, "ORIGINAL_PURGED")
    failed, _ = await stored_material(stack, db, lecture, status="failed")
    with pytest.raises(AppError) as info:
        await stack.materials.retry(material_id=failed, professor_id=other.professor_id)
    assert (info.value.status_code, info.value.code) == (404, "NOT_FOUND")
    with pytest.raises(AppError) as info:
        await stack.materials.retry(material_id=uuid4(), professor_id=owner)
    assert info.value.status_code == 404


async def test_delete_removes_row_fragments_and_original(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    material_id, key = await stored_material(stack, db, lecture, status="completed")
    await insert_fragment(
        db,
        lecture_id=lecture.id,
        kind="document",
        material_id=material_id,
        page=1,
        start_ms=None,
        end_ms=None,
    )
    await stack.materials.delete(material_id=material_id, professor_id=lecture.professor_id)
    assert await db.fetchval("SELECT count(*) FROM materials WHERE id = $1", material_id) == 0
    assert await fragment_ids(db, material_id) == []
    assert not stack.store.exists(key)
    events = [
        getattr(r, "material_id", None)
        for r in caplog.records
        if getattr(r, "event", None) == "material_deleted"
    ]
    assert events == [str(material_id)]


async def test_delete_other_professors_material_is_not_found(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    other = await make_lecture()
    material_id, key = await stored_material(stack, db, lecture, status="completed")
    with pytest.raises(AppError) as info:
        await stack.materials.delete(material_id=material_id, professor_id=other.professor_id)
    assert info.value.status_code == 404
    assert await db.fetchval("SELECT count(*) FROM materials WHERE id = $1", material_id) == 1
    assert stack.store.exists(key)


async def test_delete_is_one_transaction_and_survives_a_missing_file(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    material_id, key = await stored_material(stack, db, lecture, status="completed")
    await insert_fragment(
        db,
        lecture_id=lecture.id,
        kind="document",
        material_id=material_id,
        page=1,
        start_ms=None,
        end_ms=None,
    )
    stack.store.delete(key)  # the file is already gone
    await stack.materials.delete(material_id=material_id, professor_id=lecture.professor_id)
    assert await db.fetchval("SELECT count(*) FROM materials WHERE id = $1", material_id) == 0
    assert await fragment_ids(db, material_id) == []


async def test_deleting_the_lecture_leaves_no_fragments_and_the_orphan_sweep_removes_the_file(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    material_id, key = await stored_material(stack, db, lecture, status="completed")
    await insert_fragment(
        db,
        lecture_id=lecture.id,
        kind="document",
        material_id=material_id,
        page=1,
        start_ms=None,
        end_ms=None,
    )
    await db.execute("DELETE FROM lectures WHERE id = $1", lecture.id)
    assert await fragment_ids(db, material_id) == []
    assert await db.fetchval("SELECT count(*) FROM materials WHERE id = $1", material_id) == 0
    assert stack.store.exists(key)  # too young for the orphan sweep
    old = time.time() - 7200
    os.utime(stack.store.path(key), (old, old))
    result = await stack.materials.purge_expired()
    assert result.orphans == 1
    assert not stack.store.exists(key)


async def test_purge_expired_removes_originals_after_the_retention_period(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    done, done_key = await stored_material(stack, db, lecture, status="completed")
    failed, failed_key = await stored_material(stack, db, lecture, status="failed")
    young, young_key = await stored_material(stack, db, lecture, status="completed")
    await insert_fragment(
        db,
        lecture_id=lecture.id,
        kind="document",
        material_id=done,
        page=1,
        start_ms=None,
        end_ms=None,
    )
    await age(db, done, "finished_at", 25)
    await age(db, failed, "finished_at", 169)
    await age(db, young, "finished_at", 23)
    result = await stack.materials.purge_expired()
    assert (result.originals, result.orphans, result.expired_materials) == (2, 0, 0)
    assert not stack.store.exists(done_key) and not stack.store.exists(failed_key)
    assert stack.store.exists(young_key)
    for material_id in (done, failed):
        row = await row_of(db, material_id)
        assert row["storage_key"] is None and row["original_purged_at"] is not None
    assert (await row_of(db, young))["storage_key"] == young_key
    assert len(await fragment_ids(db, done)) == 1
    with pytest.raises(AppError) as info:
        await stack.materials.retry(material_id=failed, professor_id=lecture.professor_id)
    assert (info.value.status_code, info.value.code) == (409, "ORIGINAL_PURGED")
    purged = [r for r in caplog.records if getattr(r, "event", None) == "materials_purged"]
    assert len(purged) == 1


async def test_fragment_retention_deletes_whole_materials(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    for days, removed in ((1, True), (0, False)):
        settings = make_settings(materials_fragment_retention_days=days)
        stack = new_stack(db, settings, tmp_path / str(days))
        material_id, key = await stored_material(stack, db, lecture, status="completed")
        await insert_fragment(
            db,
            lecture_id=lecture.id,
            kind="document",
            material_id=material_id,
            page=1,
            start_ms=None,
            end_ms=None,
        )
        await age(db, material_id, "created_at", 48)
        result = await stack.materials.purge_expired()
        assert result.expired_materials == (1 if removed else 0)
        exists = await db.fetchval("SELECT count(*) FROM materials WHERE id = $1", material_id)
        assert exists == (0 if removed else 1)
        assert len(await fragment_ids(db, material_id)) == (0 if removed else 1)
        assert stack.store.exists(key) is not removed


async def test_orphan_files_are_swept_after_an_hour(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    _, known_key = await stored_material(stack, db, lecture, status="uploaded")
    old = await stack.store.write(chunks(b"old"), max_bytes=100)
    recent = await stack.store.write(chunks(b"recent"), max_bytes=100)
    stamp = time.time() - 7200
    os.utime(stack.store.path(old.key), (stamp, stamp))
    os.utime(stack.store.path(known_key), (stamp, stamp))
    stamp = time.time() - 300
    os.utime(stack.store.path(recent.key), (stamp, stamp))
    result = await stack.materials.purge_expired()
    assert result.orphans == 1
    assert not stack.store.exists(old.key)
    assert stack.store.exists(recent.key) and stack.store.exists(known_key)


async def test_worker_runs_the_sweep_on_its_interval(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    material_id, key = await stored_material(stack, db, lecture, status="completed")
    await age(db, material_id, "finished_at", 25)
    worker = MaterialWorker(
        db=db,
        settings=settings,
        processor=stack.processor,
        materials=stack.materials,
        poll_seconds=0.05,
        sweep_seconds=0.1,
    )
    stop = asyncio.Event()
    running = asyncio.create_task(worker.run(stop))
    try:
        async with asyncio.timeout(1):
            while True:
                if not stack.store.exists(key):
                    break
                await asyncio.sleep(0.02)
    finally:
        stop.set()
        await running
    assert (await row_of(db, material_id))["storage_key"] is None


async def test_a_failing_sweep_logs_only_the_error_type_and_the_worker_continues(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)
    stack = new_stack(db, settings, tmp_path)

    async def broken() -> None:
        raise RuntimeError("secret lecture.pdf text")

    stack.materials.purge_expired = broken  # type: ignore[method-assign]
    worker = MaterialWorker(
        db=db,
        settings=settings,
        processor=stack.processor,
        materials=stack.materials,
        poll_seconds=0.05,
        sweep_seconds=0.05,
    )
    stop = asyncio.Event()
    running = asyncio.create_task(worker.run(stop))
    await asyncio.sleep(0.3)
    stop.set()
    await running
    failures = [r for r in caplog.records if r.getMessage() == "material sweep failed"]
    assert len(failures) >= 2
    assert all(getattr(r, "error_type", None) == "RuntimeError" for r in failures)
    assert all(r.exc_info is None for r in failures)
    assert "secret" not in caplog.text


async def test_resubmitting_after_purge_does_not_duplicate_fragments(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = FakeExtractor(script=[pages("alpha", "beta")])
    stack = new_stack(db, settings, tmp_path, extractor)
    lecture = await make_lecture()
    material_id = await submitted(stack, lecture)
    await stack.worker.run_once()
    await age(db, material_id, "finished_at", 25)
    await stack.materials.purge_expired()
    again = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf_fixture("lecture-ru-kk-en.pdf")),
        filename="lecture.pdf",
    )
    assert again.created is False and again.material.id == material_id
    assert len(await fragment_ids(db, material_id)) == 2
