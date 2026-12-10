from __future__ import annotations

import asyncio
import logging
import threading
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from app.config import Settings
from app.db import Database
from app.materials.claim import Claim
from app.materials.types import (
    DraftFragment,
    Extraction,
    ExtractionContext,
    LeaseLost,
    MaterialWarning,
    Page,
    PermanentError,
    Probe,
    TimeRange,
    TransientError,
)
from app.observability import JsonFormatter
from app.services.concepts import ConceptCatalogService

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
SECRET = "secret filename.pdf"


def pages(*texts: str) -> Extraction:
    return Extraction(
        tuple(DraftFragment(text, Page(index)) for index, text in enumerate(texts, start=1))
    )


async def submitted(
    stack: Stack, make_lecture: MakeLecture, *, filename: str = "lecture.pdf"
) -> tuple[UUID, LectureRef]:
    lecture = await make_lecture()
    submission = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf_fixture("lecture-ru-kk-en.pdf")),
        filename=filename,
    )
    return submission.material.id, lecture


async def stored_audio(stack: Stack, db: Database, lecture: LectureRef) -> UUID:
    stored = await stack.store.write(chunks(b"ID3" + bytes(512)), max_bytes=4096)
    return await insert_material(
        db, lecture_id=lecture.id, kind="audio", language="ru", storage_key=stored.key
    )


async def acquire(db: Database, settings: Settings) -> Claim:
    claim = await Claim.acquire(
        db, worker_id="w", lease_seconds=120, max_attempts=settings.materials_max_attempts
    )
    assert claim is not None
    return claim


async def process(stack: Stack, claim: Claim) -> None:
    before = asyncio.all_tasks()
    await stack.processor.process(claim)
    assert asyncio.all_tasks() <= before, "a step or watchdog task outlived process()"


async def row_of(db: Database, material_id: UUID) -> dict[str, Any]:
    row = await db.fetchrow("SELECT * FROM materials WHERE id = $1", material_id)
    assert row is not None
    return row


async def fragment_texts(db: Database, material_id: UUID) -> list[str]:
    rows = await db.fetch(
        "SELECT text FROM transcript_segments WHERE material_id = $1 ORDER BY ordinal",
        material_id,
    )
    return [row["text"] for row in rows]


async def retry_delay(db: Database, material_id: UUID) -> float:
    value = await db.fetchval(
        "SELECT extract(epoch FROM run_after - now()) FROM materials WHERE id = $1", material_id
    )
    return float(value)


class UnreadableProbe(FakeExtractor):
    async def probe(self, ctx: ExtractionContext) -> Probe:
        self.probe_calls += 1
        raise PermanentError("PDF_UNREADABLE")


class ThreadBlockingExtractor(FakeExtractor):
    """Blocks a worker thread until the context is cancelled (or a safety timeout)."""

    def __init__(self) -> None:
        super().__init__()
        self.unblocked = threading.Event()

    async def extract(self, ctx: ExtractionContext) -> Extraction:
        self.extract_calls += 1

        def block() -> None:
            if ctx.cancelled.wait(timeout=10):
                self.unblocked.set()

        await asyncio.to_thread(block)
        return pages("too late")


class SlowExtractor(FakeExtractor):
    """Signals liveness every 0.4 s for 2.5 s through progress or put_checkpoint."""

    def __init__(self, signal: str) -> None:
        super().__init__()
        self.signal = signal

    async def extract(self, ctx: ExtractionContext) -> Extraction:
        self.extract_calls += 1
        started = time.monotonic()
        done = 0
        while time.monotonic() - started < 2.5:
            await asyncio.sleep(0.4)
            done += 1
            if self.signal == "progress":
                await ctx.progress(done, 7, "pages")
            else:
                await ctx.put_checkpoint("parts", done)
        return pages("slow but alive")


class LeaseStealingExtractor(FakeExtractor):
    """Another worker takes the row mid-extract; the next fenced write sees it."""

    def __init__(self, db: Database) -> None:
        super().__init__()
        self.db = db

    async def extract(self, ctx: ExtractionContext) -> Extraction:
        self.extract_calls += 1
        await self.db.execute(
            "UPDATE materials SET locked_by = 'other/worker' WHERE status = 'processing'"
        )
        await ctx.progress(1, 1, "pages")
        return pages("never indexed")


class RecordingConcepts(ConceptCatalogService):
    def __init__(self, db: Database, *, fail: bool = False) -> None:
        super().__init__(db)
        self.calls: list[UUID] = []
        self.fail = fail

    async def ensure_for_lecture(self, lecture_id: UUID) -> int:
        self.calls.append(lecture_id)
        if self.fail:
            raise RuntimeError("concept catalog unavailable")
        return 0


async def test_process_completes_and_indexes(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extraction = Extraction(
        pages("alpha text", "beta text").fragments, (MaterialWarning("PDF_EMPTY_PAGES", (3,)),)
    )
    extractor = FakeExtractor(probe=Probe(page_count=3), script=[extraction])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    await process(stack, await acquire(db, settings))
    row = await row_of(db, material_id)
    assert row["status"] == "completed"
    assert row["step"] is None
    assert row["error_code"] is None
    assert row["progress"] is None
    assert row["locked_by"] is None
    assert row["finished_at"] is not None
    assert row["page_count"] == 3
    assert row["fragment_count"] == 2
    assert row["warnings"] == [{"code": "PDF_EMPTY_PAGES", "pages": [3]}]
    assert row["checkpoint"] == {}
    assert await fragment_texts(db, material_id) == ["alpha text", "beta text"]
    assert (extractor.probe_calls, extractor.extract_calls) == (1, 1)


async def test_probe_is_not_repeated_after_a_transient_extract_error(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_retry_base_seconds=0)
    extractor = FakeExtractor(
        script=[TransientError("PROCESSING_ERROR"), pages("alpha text")]
    )
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    await process(stack, await acquire(db, settings))
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"]) == ("processing", "PROCESSING_ERROR")
    assert row["checkpoint"]["probe"] == {"page_count": 1}
    second = await acquire(db, settings)
    assert second.attempt == 2
    await process(stack, second)
    assert extractor.probe_calls == 1
    assert extractor.extract_calls == 2
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"]) == ("completed", None)


async def test_transient_error_schedules_a_retry_with_backoff(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    assert settings.materials_retry_base_seconds == 30
    extractor = FakeExtractor(
        script=[
            TransientError("STT_PROVIDER_UNAVAILABLE"),
            TransientError("STT_PROVIDER_UNAVAILABLE"),
        ]
    )
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, lecture = await submitted(stack, make_lecture)
    await process(stack, await acquire(db, settings))
    row = await row_of(db, material_id)
    assert row["status"] == "processing"
    assert row["error_code"] == "STT_PROVIDER_UNAVAILABLE"
    assert row["locked_by"] is None and row["locked_until"] is None
    assert 25 < await retry_delay(db, material_id) <= 30
    view = await stack.materials.get(material_id=material_id, professor_id=lecture.professor_id)
    assert view.retrying is True
    await db.execute("UPDATE materials SET run_after = now() WHERE id = $1", material_id)
    await process(stack, await acquire(db, settings))
    assert 115 < await retry_delay(db, material_id) <= 120


async def test_backoff_is_capped_at_thirty_minutes(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_max_attempts=10)
    extractor = FakeExtractor(script=[TransientError("STT_PROVIDER_UNAVAILABLE")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    await db.execute("UPDATE materials SET attempts = 3 WHERE id = $1", material_id)
    claim = await acquire(db, settings)
    assert claim.attempt == 4  # uncapped: 30 * 4**3 = 1920 s
    await process(stack, claim)
    assert 1795 < await retry_delay(db, material_id) <= 1800


async def test_attempts_exhausted_fails_with_the_last_code(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_max_attempts=1)
    extractor = FakeExtractor(script=[TransientError("STT_PROVIDER_UNAVAILABLE")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    await process(stack, await acquire(db, settings))
    row = await row_of(db, material_id)
    assert row["status"] == "failed"
    assert row["error_code"] == "STT_PROVIDER_UNAVAILABLE"
    assert row["step"] == "extract"
    assert row["locked_by"] is None
    assert row["finished_at"] is not None


async def test_permanent_error_fails_with_code_and_step(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = UnreadableProbe(script=[pages("never extracted")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    await process(stack, await acquire(db, settings))
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"], row["step"]) == ("failed", "PDF_UNREADABLE", "probe")
    assert row["attempts"] == 1
    assert row["locked_by"] is None
    assert extractor.extract_calls == 0
    assert await fragment_texts(db, material_id) == []


async def test_unclassified_exception_is_a_transient_processing_error(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    extractor = FakeExtractor(script=[RuntimeError(SECRET)])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture, filename=SECRET)
    await process(stack, await acquire(db, settings))
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"]) == ("processing", "PROCESSING_ERROR")
    assert row["locked_by"] is None
    assert any(getattr(record, "error_type", None) == "RuntimeError" for record in caplog.records)
    formatter = JsonFormatter()
    for record in caplog.records:
        assert SECRET not in record.getMessage()
        assert SECRET not in formatter.format(record)
        assert record.exc_info is None
    assert SECRET not in caplog.text


async def test_missing_original_fails_with_original_missing(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = FakeExtractor(script=[pages("never extracted")])
    stack = new_stack(db, settings, tmp_path, extractor)
    deleted, _ = await submitted(stack, make_lecture)
    stack.store.delete((await row_of(db, deleted))["storage_key"])
    await process(stack, await acquire(db, settings))
    lecture = await make_lecture()
    keyless = await insert_material(db, lecture_id=lecture.id)
    await process(stack, await acquire(db, settings))
    for material_id in (deleted, keyless):
        row = await row_of(db, material_id)
        assert (row["status"], row["error_code"], row["step"]) == (
            "failed",
            "ORIGINAL_MISSING",
            "probe",
        )
    assert (extractor.probe_calls, extractor.extract_calls) == (0, 0)


async def test_lease_lost_propagates_without_recording_an_outcome(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    stack = new_stack(db, settings, tmp_path, LeaseStealingExtractor(db))
    material_id, _ = await submitted(stack, make_lecture)
    claim = await acquire(db, settings)
    attempted: list[str] = []

    async def record(code: str, **_: object) -> None:
        attempted.append(code)

    monkeypatch.setattr(claim, "fail", record)
    monkeypatch.setattr(claim, "schedule_retry", record)
    with pytest.raises(LeaseLost):
        await stack.processor.process(claim)
    assert attempted == []
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"], row["locked_by"]) == (
        "processing",
        None,
        "other/worker",
    )
    assert await fragment_texts(db, material_id) == []


async def test_indexed_marker_skips_extraction(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = FakeExtractor()
    stack = new_stack(db, settings, tmp_path, extractor)
    lecture = await make_lecture()
    material_id = await insert_material(
        db, lecture_id=lecture.id, checkpoint={"indexed": {"fragments": 2}}, fragment_count=2
    )
    for ordinal, text in enumerate(("first page", "second page")):
        await insert_fragment(
            db,
            lecture_id=lecture.id,
            kind="document",
            material_id=material_id,
            page=ordinal + 1,
            ordinal=ordinal,
            start_ms=None,
            end_ms=None,
            text=text,
        )
    await process(stack, await acquire(db, settings))
    row = await row_of(db, material_id)
    assert (row["status"], row["step"], row["checkpoint"]) == ("completed", None, {})
    assert (extractor.probe_calls, extractor.extract_calls) == (0, 0)
    assert await fragment_texts(db, material_id) == ["first page", "second page"]


async def test_stall_guard_aborts_a_hung_step(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_stall_seconds=1)
    extractor = FakeExtractor(script=[pages("never extracted")])
    extractor.release = asyncio.Event()  # never set: extract awaits forever
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    started = time.monotonic()
    await asyncio.wait_for(process(stack, await acquire(db, settings)), timeout=10)
    assert time.monotonic() - started < 3
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"], row["step"]) == (
        "failed",
        "PROCESSING_STALLED",
        "extract",
    )

    blocking = ThreadBlockingExtractor()
    stack = new_stack(db, settings, tmp_path, blocking)
    material_id, _ = await submitted(stack, make_lecture)
    started = time.monotonic()
    await asyncio.wait_for(process(stack, await acquire(db, settings)), timeout=10)
    assert time.monotonic() - started < 3
    assert blocking.unblocked.wait(timeout=1), "the blocked thread never saw ctx.cancelled"
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"]) == ("failed", "PROCESSING_STALLED")


@pytest.mark.parametrize("signal", ["progress", "put_checkpoint"])
async def test_progress_keeps_a_slow_step_alive(
    db: Database, tmp_path: Path, make_lecture: MakeLecture, signal: str
) -> None:
    settings = make_settings(materials_stall_seconds=1)
    extractor = SlowExtractor(signal)
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    running = asyncio.create_task(process(stack, await acquire(db, settings)))
    await asyncio.sleep(1.3)
    row = await row_of(db, material_id)
    assert row["step"] == "extract"
    if signal == "progress":
        assert row["progress"]["unit"] == "pages" and row["progress"]["done"] >= 2
    else:
        assert row["checkpoint"]["parts"] >= 2
    await asyncio.wait_for(running, timeout=10)
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"]) == ("completed", None)
    assert await fragment_texts(db, material_id) == ["slow but alive"]


async def test_audio_materials_refresh_concepts_best_effort(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    def audio_extractor() -> FakeExtractor:
        return FakeExtractor(
            kind="audio",
            probe=Probe(duration_ms=2000),
            script=[Extraction((DraftFragment("first words", TimeRange(0, 1000)),))],
        )

    for concepts in (RecordingConcepts(db), RecordingConcepts(db, fail=True)):
        stack = new_stack(db, settings, tmp_path, audio_extractor(), concepts=concepts)
        lecture = await make_lecture()
        material_id = await stored_audio(stack, db, lecture)
        await process(stack, await acquire(db, settings))
        row = await row_of(db, material_id)
        assert (row["status"], row["error_code"]) == ("completed", None)
        assert row["duration_ms"] == 2000
        assert concepts.calls == [lecture.id]

    recording = RecordingConcepts(db)
    stack = new_stack(
        db, settings, tmp_path, FakeExtractor(script=[pages("a page")]), concepts=recording
    )
    material_id, _ = await submitted(stack, make_lecture)
    await process(stack, await acquire(db, settings))
    assert (await row_of(db, material_id))["status"] == "completed"
    assert recording.calls == []  # only transcript (audio) materials refresh concepts
