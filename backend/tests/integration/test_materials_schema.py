from __future__ import annotations

from collections.abc import Awaitable, Callable

import asyncpg
import pytest
from app.db import Database
from app.services.privacy import TABLE_PURPOSES, find_privacy_violations

from tests.conftest import LectureRef
from tests.support.materials import insert_fragment, insert_material

MakeLecture = Callable[..., Awaitable[LectureRef]]


async def test_document_fragment_requires_page_and_material(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    good = {"lecture_id": lecture.id, "kind": "document", "start_ms": None, "end_ms": None}
    with pytest.raises(asyncpg.CheckViolationError):
        await insert_fragment(db, material_id=material, page=None, **good)
    with pytest.raises(asyncpg.CheckViolationError):
        await insert_fragment(db, material_id=None, page=1, **good)
    with pytest.raises(asyncpg.CheckViolationError):
        await insert_fragment(
            db,
            lecture_id=lecture.id,
            kind="document",
            material_id=material,
            page=1,
            start_ms=5,
            end_ms=None,
        )
    await insert_fragment(db, material_id=material, page=1, **good)


async def test_transcript_fragment_rejects_a_page(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    with pytest.raises(asyncpg.CheckViolationError):
        await insert_fragment(db, lecture_id=lecture.id, page=2)
    await insert_fragment(db, lecture_id=lecture.id)


async def test_fragment_ordinal_is_unique_per_material(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    doc = {
        "lecture_id": lecture.id,
        "kind": "document",
        "material_id": material,
        "page": 1,
        "start_ms": None,
        "end_ms": None,
    }
    await insert_fragment(db, ordinal=0, **doc)
    with pytest.raises(asyncpg.UniqueViolationError):
        await insert_fragment(db, ordinal=0, **doc)
    await insert_fragment(db, lecture_id=lecture.id, ordinal=0)
    await insert_fragment(db, lecture_id=lecture.id, ordinal=0, start_ms=1, end_ms=2)


async def test_deleting_a_material_deletes_its_fragments(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    await insert_fragment(
        db,
        lecture_id=lecture.id,
        kind="document",
        material_id=material,
        page=1,
        start_ms=None,
        end_ms=None,
    )
    await db.execute("DELETE FROM materials WHERE id = $1", material)
    count = await db.fetchval("SELECT count(*) FROM transcript_segments WHERE material_id = $1", material)
    assert count == 0


async def test_deleting_a_lecture_deletes_materials_and_fragments(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    await insert_fragment(
        db,
        lecture_id=lecture.id,
        kind="document",
        material_id=material,
        page=1,
        start_ms=None,
        end_ms=None,
    )
    await db.execute("DELETE FROM lectures WHERE id = $1", lecture.id)
    assert await db.fetchval("SELECT count(*) FROM materials WHERE id = $1", material) == 0
    assert (
        await db.fetchval("SELECT count(*) FROM transcript_segments WHERE lecture_id = $1", lecture.id)
        == 0
    )


async def test_same_bytes_cannot_be_stored_twice_per_lecture(
    db: Database, make_lecture: MakeLecture
) -> None:
    first = await make_lecture()
    second = await make_lecture()
    sha = "a" * 64
    await insert_material(db, lecture_id=first.id, sha256=sha)
    with pytest.raises(asyncpg.UniqueViolationError):
        await insert_material(db, lecture_id=first.id, sha256=sha)
    await insert_material(db, lecture_id=second.id, sha256=sha)


async def test_lock_is_only_allowed_while_processing(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    with pytest.raises(asyncpg.CheckViolationError):
        await insert_material(db, lecture_id=lecture.id, status="uploaded", locked_by="worker-1")
    await insert_material(db, lecture_id=lecture.id, status="processing", locked_by="worker-1")


async def test_pdf_material_cannot_carry_audio_columns(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    with pytest.raises(asyncpg.CheckViolationError):
        await insert_material(db, lecture_id=lecture.id, kind="pdf", duration_ms=1000)
    with pytest.raises(asyncpg.CheckViolationError):
        await insert_material(db, lecture_id=lecture.id, kind="pdf", offset_ms=5)


async def test_fragment_source_accepts_pdf(db: Database, make_lecture: MakeLecture) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    fragment = await insert_fragment(
        db,
        lecture_id=lecture.id,
        kind="document",
        material_id=material,
        page=1,
        start_ms=None,
        end_ms=None,
    )
    await db.execute("UPDATE transcript_segments SET source = 'pdf' WHERE id = $1", fragment)
    assert await db.fetchval("SELECT source FROM transcript_segments WHERE id = $1", fragment) == "pdf"


async def test_manifest_describes_materials_and_has_no_identity_columns(db: Database) -> None:
    columns = await db.fetch(
        "SELECT table_name, column_name FROM information_schema.columns "
        "WHERE table_schema = 'public'"
    )
    assert find_privacy_violations(columns) == []
    assert "materials" in TABLE_PURPOSES
    assert "PDF" in TABLE_PURPOSES["transcript_segments"]
