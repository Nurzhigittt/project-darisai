from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from app.config import Settings
from app.db import Database
from app.materials.claim import Claim
from app.materials.processor import Processor
from app.materials.types import DraftFragment, Extraction, Page
from app.materials.worker import HEARTBEAT_KEY, WorkerHeartbeat
from app.observability import JsonFormatter
from app.redis_client import RedisClient
from redis.exceptions import ConnectionError as RedisConnectionError

from tests.conftest import LectureRef, make_settings
from tests.support.materials import (
    FakeExtractor,
    Stack,
    chunks,
    new_stack,
    new_worker,
    pdf_fixture,
)

MakeLecture = Callable[..., Awaitable[LectureRef]]
SECRET = "secret worker failure.pdf"


def pages(*texts: str) -> Extraction:
    return Extraction(
        tuple(DraftFragment(text, Page(index)) for index, text in enumerate(texts, start=1))
    )


def blocked(script: list[Extraction | BaseException]) -> FakeExtractor:
    """An extractor whose `extract` waits until the test sets `release`."""
    extractor = FakeExtractor(script=script)
    extractor.release = asyncio.Event()
    return extractor


async def submitted(stack: Stack, make_lecture: MakeLecture) -> tuple[UUID, LectureRef]:
    lecture = await make_lecture()
    submission = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf_fixture("lecture-ru-kk-en.pdf")),
        filename="lecture.pdf",
    )
    return submission.material.id, lecture


async def row_of(db: Database, material_id: UUID) -> dict[str, Any]:
    row = await db.fetchrow("SELECT * FROM materials WHERE id = $1", material_id)
    assert row is not None
    return row


async def fragment_texts(db: Database, lecture_id: UUID) -> list[str]:
    rows = await db.fetch(
        "SELECT text FROM transcript_segments WHERE lecture_id = $1 ORDER BY ordinal",
        lecture_id,
    )
    return [row["text"] for row in rows]


async def expire(db: Database, material_id: UUID) -> None:
    await db.execute(
        "UPDATE materials SET locked_until = now() - interval '1 second' WHERE id = $1",
        material_id,
    )


async def eventually(check: Callable[[], Awaitable[bool]], timeout: float = 10) -> None:
    async with asyncio.timeout(timeout):
        while True:
            if await check():
                return
            await asyncio.sleep(0.05)


@pytest.fixture
async def redis_client(settings: Settings) -> AsyncIterator[RedisClient]:
    client = RedisClient(settings)
    await client.connect()
    await client.client.delete(HEARTBEAT_KEY)
    try:
        yield client
    finally:
        await client.client.delete(HEARTBEAT_KEY)
        await client.disconnect()


async def test_run_once_returns_false_when_nothing_is_queued(
    db: Database, settings: Settings, tmp_path: Path
) -> None:
    stack = new_stack(db, settings, tmp_path)
    assert await stack.worker.run_once() is False


async def test_run_once_claims_nothing_once_stop_is_set(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    # A shutdown must stop claiming: a stop that lands during the beat skips the claim.
    stack = new_stack(db, settings, tmp_path)
    stop = asyncio.Event()
    stop.set()
    material_id, _ = await submitted(stack, make_lecture)
    assert await stack.worker.run_once(stop) is False
    row = await row_of(db, material_id)
    assert (row["status"], row["attempts"], row["locked_by"]) == ("uploaded", 0, None)


async def test_run_once_processes_one_material_to_completion(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)
    extractor = FakeExtractor(script=[pages("alpha text", "beta text")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, lecture = await submitted(stack, make_lecture)
    before = asyncio.all_tasks()
    assert await stack.worker.run_once() is True
    assert asyncio.all_tasks() <= before, "the attempt or its heartbeat outlived run_once()"
    row = await row_of(db, material_id)
    assert (row["status"], row["locked_by"], row["attempts"]) == ("completed", None, 1)
    assert await fragment_texts(db, lecture.id) == ["alpha text", "beta text"]
    claimed = [
        (getattr(r, "material_id", None), getattr(r, "attempt", None))
        for r in caplog.records
        if getattr(r, "event", None) == "material_claimed"
    ]
    assert claimed == [(str(material_id), 1)]
    assert await stack.worker.run_once() is False


async def test_two_workers_never_process_the_same_material(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = FakeExtractor(script=[pages("only once"), pages("never twice")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, lecture = await submitted(stack, make_lecture)
    second = new_worker(db, settings, stack.processor)
    results = await asyncio.gather(stack.worker.run_once(), second.run_once())
    assert sorted(results) == [False, True]
    assert extractor.extract_calls == 1
    assert (await row_of(db, material_id))["status"] == "completed"
    assert await fragment_texts(db, lecture.id) == ["only once"]


@pytest.mark.parametrize("crash_point", ["extract", "index"])
async def test_a_crashed_worker_is_replaced_without_duplicate_fragments(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture, crash_point: str
) -> None:
    extraction = pages("alpha", "beta", "gamma")
    # After a crash past the index step the survivor must not extract again (an empty script fails).
    extractor = blocked([extraction] if crash_point == "extract" else [])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, lecture = await submitted(stack, make_lecture)
    crashed = await Claim.acquire(
        db, worker_id="crashed", lease_seconds=120, max_attempts=settings.materials_max_attempts
    )
    assert crashed is not None
    if crash_point == "extract":
        dying = asyncio.create_task(stack.processor.process(crashed))
        await asyncio.wait_for(extractor.started.wait(), timeout=5)
        dying.cancel()  # the process dies mid-extract: nothing hands its lease back
        await asyncio.gather(dying, return_exceptions=True)
    else:
        await stack.indexer.replace(crashed, extraction)  # then the process dies
    assert (await row_of(db, material_id))["locked_by"] == crashed.token
    assert await stack.worker.run_once() is False  # the dead worker's lease is still live
    await expire(db, material_id)
    assert extractor.release is not None
    extractor.release.set()
    assert await stack.worker.run_once() is True
    row = await row_of(db, material_id)
    assert (row["status"], row["attempts"], row["fragment_count"]) == ("completed", 2, 3)
    assert await fragment_texts(db, lecture.id) == ["alpha", "beta", "gamma"]
    # The survivor resumes from the checkpoint: no second probe, no extract after indexing.
    calls = (extractor.probe_calls, extractor.extract_calls)
    assert calls == ((1, 2) if crash_point == "extract" else (0, 0))


@pytest.mark.parametrize("noticed_by", ["fence", "heartbeat"])
async def test_lease_lost_mid_attempt_stops_the_slow_attempt(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture, noticed_by: str
) -> None:
    slow = blocked([pages("slow page")])
    fast = FakeExtractor(script=[pages("fast one", "fast two")])
    first = new_stack(db, settings, tmp_path, slow)
    second = new_stack(db, settings, tmp_path, fast)  # same originals directory
    material_id, lecture = await submitted(first, make_lecture)
    # "fence": worker 1 never renews in time, so only its fenced writes can notice the loss.
    slow_worker = new_worker(
        db, settings, first.processor, heartbeat_seconds=30.0 if noticed_by == "fence" else 0.1
    )
    before = asyncio.all_tasks()
    running = asyncio.create_task(slow_worker.run_once())
    await asyncio.wait_for(slow.started.wait(), timeout=5)
    for _ in range(20):  # a renewal may land between the expiry and the takeover: expire again
        await expire(db, material_id)
        if await second.worker.run_once():
            break
    else:
        pytest.fail("worker 2 never took over the expired lease")
    if noticed_by == "heartbeat":
        # The heartbeat task sees the takeover and stops the attempt while extract still blocks.
        assert await asyncio.wait_for(asyncio.shield(running), timeout=5) is True
        assert slow.script, "the abandoned extract call returned"
    assert slow.release is not None
    slow.release.set()
    assert await asyncio.wait_for(running, timeout=5) is True
    assert asyncio.all_tasks() <= before
    row = await row_of(db, material_id)
    assert (row["status"], row["locked_by"], row["fragment_count"]) == ("completed", None, 2)
    assert await fragment_texts(db, lecture.id) == ["fast one", "fast two"]


async def test_a_file_that_kills_its_worker_four_times_is_failed_not_retried_forever(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    assert settings.materials_max_attempts == 4
    extractor = FakeExtractor(script=[pages("never extracted")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    for attempt in range(1, 5):
        claim = await Claim.acquire(db, worker_id="doomed", lease_seconds=120, max_attempts=4)
        assert claim is not None and claim.attempt == attempt
        await expire(db, material_id)  # the worker died; its lease runs out
    assert await stack.worker.run_once() is False
    row = await row_of(db, material_id)
    assert (row["status"], row["error_code"], row["locked_by"]) == (
        "failed",
        "PROCESSING_CRASHED",
        None,
    )
    assert row["attempts"] == 4
    assert extractor.extract_calls == 0


async def test_shutdown_releases_a_running_attempt_after_the_grace_period(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_shutdown_grace_seconds=1)
    idle = new_worker(db, settings, new_stack(db, settings, tmp_path).processor, poll_seconds=30)
    stop = asyncio.Event()
    idling = asyncio.create_task(idle.run(stop))
    await asyncio.sleep(0.2)  # the empty queue sends it into its 30 s poll wait
    started = time.monotonic()
    stop.set()
    await asyncio.wait_for(idling, timeout=5)
    assert time.monotonic() - started < 1

    extractor = blocked([pages("never extracted")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    before = asyncio.all_tasks()
    stop = asyncio.Event()
    running = asyncio.create_task(stack.worker.run(stop))
    await asyncio.wait_for(extractor.started.wait(), timeout=5)
    row = await row_of(db, material_id)
    assert (row["status"], row["step"], row["attempts"]) == ("processing", "extract", 1)
    started = time.monotonic()
    stop.set()
    await asyncio.wait_for(running, timeout=5)
    assert 0.9 <= time.monotonic() - started < 3
    assert asyncio.all_tasks() <= before
    row = await row_of(db, material_id)
    assert (row["status"], row["locked_by"], row["locked_until"]) == ("processing", None, None)
    assert row["attempts"] == 0
    assert row["checkpoint"] == {"probe": {"page_count": 1}}
    assert extractor.script, "the cancelled extract call returned"


async def test_shutdown_lets_a_running_attempt_finish_within_the_grace_period(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_shutdown_grace_seconds=5)
    extractor = blocked([pages("finished during shutdown")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    stop = asyncio.Event()
    running = asyncio.create_task(stack.worker.run(stop))
    await asyncio.wait_for(extractor.started.wait(), timeout=5)
    stop.set()
    await asyncio.sleep(0.2)
    assert not running.done()
    assert extractor.release is not None
    extractor.release.set()
    await asyncio.wait_for(running, timeout=5)
    row = await row_of(db, material_id)
    assert (row["status"], row["locked_by"]) == ("completed", None)


async def test_deleting_a_material_during_processing_leaves_nothing(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    extractor = blocked([pages("never indexed")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, lecture = await submitted(stack, make_lecture)
    before = asyncio.all_tasks()
    running = asyncio.create_task(stack.worker.run_once())
    await asyncio.wait_for(extractor.started.wait(), timeout=5)
    await db.execute("DELETE FROM materials WHERE id = $1", material_id)
    # The heartbeat finds the row gone and stops the attempt; extract never returns.
    assert await asyncio.wait_for(running, timeout=5) is True
    assert extractor.release is not None
    extractor.release.set()
    await asyncio.sleep(0.1)
    assert extractor.script, "the abandoned extract call returned"
    assert asyncio.all_tasks() <= before
    assert await db.fetchval("SELECT count(*) FROM materials WHERE id = $1", material_id) == 0
    assert await fragment_texts(db, lecture.id) == []


async def test_a_failed_lease_renewal_is_retried_on_the_next_tick(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    extractor = blocked([pages("kept alive")])
    stack = new_stack(db, settings, tmp_path, extractor)
    material_id, _ = await submitted(stack, make_lecture)
    renew = Claim.heartbeat
    renewals: list[float] = []

    async def flaky_renewal(claim: Claim, lease_seconds: float) -> None:
        renewals.append(lease_seconds)
        if len(renewals) == 1:
            raise ConnectionResetError("database connection reset")
        await renew(claim, lease_seconds)

    monkeypatch.setattr(Claim, "heartbeat", flaky_renewal)
    running = asyncio.create_task(stack.worker.run_once())
    await asyncio.wait_for(extractor.started.wait(), timeout=5)

    async def renewed_twice_more() -> bool:
        return len(renewals) >= 3

    await eventually(renewed_twice_more, timeout=5)
    row = await row_of(db, material_id)
    assert row["locked_by"] is not None
    assert await db.fetchval(
        "SELECT locked_until > now() FROM materials WHERE id = $1", material_id
    )
    assert extractor.release is not None
    extractor.release.set()
    assert await asyncio.wait_for(running, timeout=5) is True
    assert (await row_of(db, material_id))["status"] == "completed"


class FailsOnce(Processor):
    """Raises outside the material's own failure handling on its first call."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.failed: list[UUID] = []

    async def process(self, claim: Claim) -> None:
        if not self.failed:
            self.failed.append(claim.material_id)
            raise RuntimeError(SECRET)
        await super().process(claim)


async def test_run_survives_a_failing_iteration_and_keeps_processing(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    extractor = FakeExtractor(script=[pages("first page"), pages("second page")])
    stack = new_stack(db, settings, tmp_path, extractor)
    processor = FailsOnce(
        db=db,
        settings=settings,
        store=stack.store,
        extractors={"pdf": extractor},
        indexer=stack.indexer,
    )
    worker = new_worker(db, settings, processor)
    failing, _ = await submitted(stack, make_lecture)
    following, _ = await submitted(stack, make_lecture)
    stop = asyncio.Event()
    running = asyncio.create_task(worker.run(stop))

    async def both_completed() -> bool:
        statuses = await db.fetch(
            "SELECT status FROM materials WHERE id = ANY($1::uuid[])", [failing, following]
        )
        return [row["status"] for row in statuses] == ["completed", "completed"]

    await eventually(both_completed)
    stop.set()
    await asyncio.wait_for(running, timeout=5)
    assert processor.failed == [failing]
    assert (await row_of(db, failing))["attempts"] == 2  # re-claimed once its lease ran out
    assert (await row_of(db, following))["attempts"] == 1
    assert any(getattr(r, "error_type", None) == "RuntimeError" for r in caplog.records)
    formatter = JsonFormatter()
    for record in caplog.records:
        assert record.exc_info is None
        assert SECRET not in record.getMessage()
        assert SECRET not in formatter.format(record)
    assert SECRET not in caplog.text
    lifecycle = {"worker_started", "worker_stopped"}
    events = [getattr(r, "event", None) for r in caplog.records]
    assert [event for event in events if event in lifecycle] == ["worker_started", "worker_stopped"]


async def test_run_once_writes_the_heartbeat_key(
    db: Database, settings: Settings, tmp_path: Path, redis_client: RedisClient
) -> None:
    stack = new_stack(db, settings, tmp_path, redis=redis_client)
    assert stack.heartbeat is not None
    assert await stack.heartbeat.alive() is False
    assert await stack.worker.run_once() is False
    assert await redis_client.client.exists(HEARTBEAT_KEY) == 1
    datetime.fromisoformat(await redis_client.client.get(HEARTBEAT_KEY))
    assert 0 < await redis_client.client.ttl(HEARTBEAT_KEY) <= 45
    assert await stack.heartbeat.alive() is True


async def test_the_key_is_renewed_while_a_long_attempt_runs(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    redis_client: RedisClient,
) -> None:
    extractor = blocked([pages("a long attempt")])
    stack = new_stack(db, settings, tmp_path, extractor)
    heartbeat = WorkerHeartbeat(redis_client, ttl_seconds=1)
    worker = new_worker(db, settings, stack.processor, heartbeat=heartbeat)
    await submitted(stack, make_lecture)
    running = asyncio.create_task(worker.run_once())
    await asyncio.wait_for(extractor.started.wait(), timeout=5)
    assert await redis_client.client.pttl(HEARTBEAT_KEY) <= 1000
    for _ in range(15):  # 1.5 s: longer than the key lives without a renewal
        await asyncio.sleep(0.1)
        assert await heartbeat.alive() is True
    assert extractor.release is not None
    extractor.release.set()
    assert await asyncio.wait_for(running, timeout=5) is True


async def test_an_unreachable_redis_never_stops_the_worker(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(redis_url="redis://127.0.0.1:1/15")
    unreachable = RedisClient(settings)
    with pytest.raises(RedisConnectionError):
        await unreachable.connect()
    try:
        extractor = FakeExtractor(script=[pages("processed without redis")])
        stack = new_stack(db, settings, tmp_path, extractor, redis=unreachable)
        assert stack.heartbeat is not None
        assert await stack.heartbeat.alive() is None
        await stack.heartbeat.beat("worker")
        material_id, _ = await submitted(stack, make_lecture)
        assert await stack.worker.run_once() is True
        assert (await row_of(db, material_id))["status"] == "completed"
    finally:
        await unreachable.disconnect()
