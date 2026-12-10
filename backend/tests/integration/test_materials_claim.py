from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

import pytest
from app.db import Database
from app.materials.claim import _CLAIM, Claim
from app.materials.types import LeaseLost, Probe

from tests.conftest import LectureRef
from tests.support.materials import insert_material

MakeLecture = Callable[..., Awaitable[LectureRef]]
LEASE = 120.0


async def acquire(db: Database, *, max_attempts: int = 4) -> Claim | None:
    return await Claim.acquire(db, worker_id="w", lease_seconds=LEASE, max_attempts=max_attempts)


async def row_of(db: Database, material_id: UUID) -> dict[str, Any]:
    row = await db.fetchrow("SELECT * FROM materials WHERE id = $1", material_id)
    assert row is not None
    return row


async def expire(db: Database, material_id: UUID) -> None:
    await db.execute(
        "UPDATE materials SET locked_until = now() - interval '1 second' WHERE id = $1",
        material_id,
    )


async def test_acquire_returns_none_on_an_empty_queue(db: Database) -> None:
    assert await acquire(db) is None


async def test_acquire_claims_an_uploaded_material(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id, storage_key="k.bin")
    claim = await acquire(db)
    assert claim is not None
    assert (claim.material_id, claim.lecture_id, claim.kind) == (material, lecture.id, "pdf")
    assert claim.storage_key == "k.bin"
    assert claim.attempt == 1
    row = await row_of(db, material)
    assert row["status"] == "processing"
    assert row["attempts"] == 1
    assert row["locked_by"] == claim.token
    remaining = await db.fetchval(
        "SELECT extract(epoch FROM locked_until - now()) FROM materials WHERE id = $1", material
    )
    assert LEASE - 5 < remaining <= LEASE


async def test_two_concurrent_acquires_take_one_material_each(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    await insert_material(db, lecture_id=lecture.id)
    claims = await asyncio.gather(acquire(db), acquire(db))
    assert len([claim for claim in claims if claim is not None]) == 1


async def test_acquire_respects_run_after_and_live_leases(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(
        db, lecture_id=lecture.id, run_after=await db.fetchval("SELECT now() + interval '1 hour'")
    )
    assert await acquire(db) is None
    await db.execute("UPDATE materials SET run_after = now() WHERE id = $1", material)
    assert await acquire(db) is not None
    assert await acquire(db) is None  # live lease


async def test_expired_lease_is_reclaimed_and_counts_an_attempt(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    first = await acquire(db)
    assert first is not None
    await expire(db, material)
    second = await acquire(db)
    assert second is not None
    assert second.attempt == 2
    assert second.token != first.token


async def test_heartbeat_extends_the_lease(db: Database, make_lecture: MakeLecture) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    claim = await acquire(db)
    assert claim is not None
    await expire(db, material)
    await claim.heartbeat(300)
    remaining = await db.fetchval(
        "SELECT extract(epoch FROM locked_until - now()) FROM materials WHERE id = $1", material
    )
    assert 295 < remaining <= 300


CALLS: dict[str, Callable[[Claim], Awaitable[None]]] = {
    "heartbeat": lambda c: c.heartbeat(60),
    "set_step": lambda c: c.set_step("extract"),
    "set_progress": lambda c: c.set_progress(1, 2, "pages"),
    "put_checkpoint": lambda c: c.put_checkpoint("k", 1),
    "record_probe": lambda c: c.record_probe(Probe(page_count=4)),
    "complete": lambda c: c.complete(),
    "fail": lambda c: c.fail("X", step="extract"),
    "schedule_retry": lambda c: c.schedule_retry("X", delay_seconds=30),
    "release": lambda c: c.release(),
}


@pytest.mark.parametrize("name", list(CALLS))
async def test_every_fenced_write_raises_lease_lost_after_takeover(
    db: Database, make_lecture: MakeLecture, name: str
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    first = await acquire(db)
    assert first is not None
    await expire(db, material)
    assert await acquire(db) is not None
    before = await row_of(db, material)
    with pytest.raises(LeaseLost):
        await CALLS[name](first)
    assert await row_of(db, material) == before


async def test_fence_inside_a_transaction(db: Database, make_lecture: MakeLecture) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    first = await acquire(db)
    assert first is not None
    async with db.transaction() as connection:
        await first.fence(connection)
    await expire(db, material)
    assert await acquire(db) is not None
    with pytest.raises(LeaseLost):
        async with db.transaction() as connection:
            await first.fence(connection)


@pytest.mark.parametrize("error_code", [None, "STT_PROVIDER_UNAVAILABLE"])
async def test_exhausted_expired_materials_fail_as_crashed(
    db: Database, make_lecture: MakeLecture, error_code: str | None
) -> None:
    lecture = await make_lecture()
    material = await insert_material(
        db,
        lecture_id=lecture.id,
        status="processing",
        attempts=4,
        progress={"unit": "pages", "done": 1, "total": 2},
        error_code=error_code,
        locked_by="dead/1",
        locked_until=await db.fetchval("SELECT now() - interval '1 minute'"),
    )
    assert await acquire(db, max_attempts=4) is None
    row = await row_of(db, material)
    assert row["status"] == "failed"
    assert row["error_code"] == (error_code or "PROCESSING_CRASHED")
    assert row["locked_by"] is None and row["locked_until"] is None
    assert row["progress"] is None
    assert row["finished_at"] is not None


async def test_schedule_retry_keeps_processing_clears_the_lock_and_delays(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    claim = await acquire(db)
    assert claim is not None
    await claim.schedule_retry("STT_PROVIDER_UNAVAILABLE", delay_seconds=3600)
    row = await row_of(db, material)
    assert row["status"] == "processing"
    assert row["locked_by"] is None
    assert row["error_code"] == "STT_PROVIDER_UNAVAILABLE"
    assert await db.fetchval("SELECT run_after > now() FROM materials WHERE id = $1", material)
    assert await acquire(db) is None
    await db.execute("UPDATE materials SET run_after = now() WHERE id = $1", material)
    again = await acquire(db)
    assert again is not None
    assert again.attempt == 2


async def test_release_returns_the_attempt_and_keeps_the_checkpoint(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id, checkpoint={"a": 1})
    claim = await acquire(db)
    assert claim is not None
    await claim.release()
    row = await row_of(db, material)
    assert row["attempts"] == 0
    assert row["locked_by"] is None
    assert row["checkpoint"] == {"a": 1}
    assert await db.fetchval("SELECT run_after <= now() FROM materials WHERE id = $1", material)


async def test_complete_clears_checkpoint_error_and_lock_and_sets_finished_at(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(
        db, lecture_id=lecture.id, checkpoint={"a": 1}, error_code="OLD"
    )
    claim = await acquire(db)
    assert claim is not None
    await claim.set_step("finalize")
    await claim.set_progress(1, 2, "pages")
    await claim.complete()
    row = await row_of(db, material)
    assert row["status"] == "completed"
    assert row["step"] is None
    assert row["error_code"] is None
    assert row["progress"] is None
    assert row["checkpoint"] == {}
    assert row["locked_by"] is None and row["locked_until"] is None
    assert row["finished_at"] is not None


async def test_fail_records_step_code_and_finish_time_and_keeps_checkpoint(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id, checkpoint={"a": 1})
    claim = await acquire(db)
    assert claim is not None
    await claim.fail("PDF_CORRUPT", step="extract")
    row = await row_of(db, material)
    assert (row["status"], row["step"], row["error_code"]) == ("failed", "extract", "PDF_CORRUPT")
    assert row["checkpoint"] == {"a": 1}
    assert row["locked_by"] is None
    assert row["finished_at"] is not None


async def test_put_checkpoint_merges_keys(db: Database, make_lecture: MakeLecture) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id, checkpoint={"a": 1})
    claim = await acquire(db)
    assert claim is not None
    await claim.put_checkpoint("b", {"x": [1, 2]})
    await claim.put_checkpoint("a", 2)
    await claim.put_checkpoint("c", None)
    expected = {"a": 2, "b": {"x": [1, 2]}, "c": None}
    assert (await row_of(db, material))["checkpoint"] == expected
    assert claim.checkpoint == expected


async def test_record_probe_writes_columns_and_checkpoint(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    claim = await acquire(db)
    assert claim is not None
    await claim.record_probe(Probe(page_count=4))
    row = await row_of(db, material)
    assert row["page_count"] == 4
    assert row["checkpoint"] == {"probe": {"page_count": 4}}
    assert claim.checkpoint == {"probe": {"page_count": 4}}


async def test_set_progress_stores_unit_done_total(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    claim = await acquire(db)
    assert claim is not None
    await claim.set_progress(3, 9, "pages")
    assert (await row_of(db, material))["progress"] == {"unit": "pages", "done": 3, "total": 9}


async def test_claim_statement_never_takes_an_exhausted_expired_material(
    db: Database, make_lecture: MakeLecture
) -> None:
    # Models a lease expiring between the reaper and the claim statement.
    lecture = await make_lecture()
    material = await insert_material(
        db,
        lecture_id=lecture.id,
        status="processing",
        attempts=4,
        locked_by="dead/1",
        locked_until=await db.fetchval("SELECT now() - interval '1 minute'"),
    )
    assert await db.fetchrow(_CLAIM, "w/x", LEASE, 4) is None
    assert (await row_of(db, material))["attempts"] == 4
    assert await acquire(db, max_attempts=4) is None
    assert (await row_of(db, material))["attempts"] == 4
