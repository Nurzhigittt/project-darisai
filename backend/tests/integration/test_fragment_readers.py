from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any

import pytest
from app.axiom.models import RetrievalContext
from app.config import Settings
from app.context import AppContext
from app.db import Database
from app.errors import AppError

from tests.conftest import LectureRef
from tests.support.materials import insert_fragment, insert_material

MakeLecture = Callable[..., Awaitable[LectureRef]]


@pytest.fixture
async def app_context(settings: Settings, db: Database) -> AsyncIterator[AppContext]:
    context = AppContext.build(settings)
    await context.db.connect()
    await context.redis.connect()
    try:
        yield context
    finally:
        await context.redis.close()
        await context.db.disconnect()


async def _mixed_lecture(db: Database, make_lecture: MakeLecture) -> LectureRef:
    """A lecture with two transcript rows and one document fragment on page 3."""

    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    await insert_fragment(
        db, lecture_id=lecture.id, ordinal=0, start_ms=0, end_ms=1_000,
        text="Pressure is force per unit area.",
    )
    await insert_fragment(
        db, lecture_id=lecture.id, ordinal=1, start_ms=1_000, end_ms=2_000,
        text="Temperature measures average kinetic energy.",
    )
    await insert_fragment(
        db, lecture_id=lecture.id, kind="document", material_id=material, page=3,
        start_ms=None, end_ms=None, text="Slide text about the ideal gas law.",
    )
    return lecture


async def test_get_transcript_ignores_document_fragments(
    app_context: AppContext, db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await _mixed_lecture(db, make_lecture)
    segments, _ = await app_context.transcripts.get_transcript(lecture.id)
    assert len(segments) == 2


async def test_segments_for_retrieval_ignores_document_fragments(
    app_context: AppContext, db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await _mixed_lecture(db, make_lecture)
    rows = await app_context.transcripts.segments_for_retrieval(lecture.id)
    assert len(rows) == 2
    assert all(isinstance(row.start_ms, int) and isinstance(row.end_ms, int) for row in rows)
    windowed = await app_context.transcripts.segments_for_retrieval(
        lecture.id, start_ms=0, end_ms=5_000
    )
    assert len(windowed) == 2


async def test_concept_catalog_survives_document_fragments(
    app_context: AppContext, db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await _mixed_lecture(db, make_lecture)
    await app_context.concept_catalog.ensure_for_lecture(lecture.id)
    titles = await db.fetch("SELECT title FROM concepts WHERE lecture_id = $1", lecture.id)
    assert titles
    assert not any("gas law" in str(row["title"]).lower() for row in titles)


async def test_pdf_only_lecture_is_not_replayable(
    app_context: AppContext, db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    await insert_fragment(
        db, lecture_id=lecture.id, kind="document", material_id=material, page=3,
        start_ms=None, end_ms=None,
    )
    token = app_context.codec.issue(scope="replay", lecture_id=lecture.id, ttl_seconds=600)
    with pytest.raises(AppError) as raised:
        await app_context.replay.start(
            lecture_id=lecture.id, replay_token=token.raw_token, offsets=[500]
        )
    assert raised.value.status_code == 409
    assert raised.value.code == "TRANSCRIPT_REQUIRED"


async def test_replay_start_retrieves_transcript_fragments_only(
    app_context: AppContext,
    db: Database,
    make_lecture: MakeLecture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The recap uses only the temporal window, so start never loads document text.
    lecture = await _mixed_lecture(db, make_lecture)
    retrieve = app_context.retrieval.retrieve
    scopes: list[object] = []

    async def spy(**kwargs: Any) -> RetrievalContext:
        scopes.append(kwargs.get("scope", "all"))
        return await retrieve(**kwargs)

    monkeypatch.setattr(app_context.retrieval, "retrieve", spy)
    token = app_context.codec.issue(scope="replay", lecture_id=lecture.id, ttl_seconds=600)
    started = await app_context.replay.start(
        lecture_id=lecture.id, replay_token=token.raw_token, offsets=[500]
    )
    assert started.moments
    assert scopes == ["transcript"]


async def test_temporal_retriever_survives_document_fragments(
    app_context: AppContext, db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await _mixed_lecture(db, make_lecture)
    context = await app_context.retrieval.retrieve(
        lecture_id=lecture.id,
        focus_offset_ms=500,
        query="ideal gas law pressure",
        scope="transcript",
    )
    returned = [*context.temporal_segments, *context.semantic_segments]
    assert returned
    transcript_ids = {
        row["id"] for row in await db.fetch(
            "SELECT id FROM transcript_segments WHERE lecture_id = $1 AND kind = 'transcript'",
            lecture.id,
        )
    }
    assert all(segment.segment_id in transcript_ids for segment in returned)
    assert all(isinstance(segment.start_ms, int) for segment in returned)


async def test_demo_state_counts_only_transcript_fragments(
    app_context: AppContext, db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await _mixed_lecture(db, make_lecture)
    await db.execute("UPDATE lectures SET is_demo = true WHERE id = $1", lecture.id)
    await db.execute(
        """
        INSERT INTO demo_sessions (lecture_id, professor_id, scenario, expires_at)
        VALUES ($1, $2, 'test', now() + interval '1 hour')
        """,
        lecture.id,
        lecture.professor_id,
    )
    result = await app_context.demo.reset(lecture.id, lecture.professor_id)
    assert result.transcript_segments == 2
