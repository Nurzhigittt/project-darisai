"""Data migrations that correct drafts stored by older code.

The runner applies each file once, before these tests run, so each test inserts rows
shaped like the old data and runs the migration's SQL again. Both files are written
to be safe to repeat.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any
from uuid import UUID

from app.db import Database

from tests.conftest import LectureRef

MakeLecture = Callable[..., Awaitable[LectureRef]]
MIGRATIONS = Path(__file__).resolve().parents[2] / "migrations"


async def _insert_draft(db: Database, lecture_id: UUID, payload: dict[str, Any], source: str) -> UUID:
    value = await db.fetchval(
        """
        INSERT INTO insights (lecture_id, kind, audience, payload, source)
        VALUES ($1, 'brief_next', 'professor', $2, $3)
        RETURNING id
        """,
        lecture_id,
        payload,
        source,
    )
    assert isinstance(value, UUID)
    return value


async def _payload(db: Database, insight_id: UUID) -> dict[str, Any]:
    data = await db.fetchval("SELECT payload FROM insights WHERE id = $1", insight_id)
    assert isinstance(data, dict)
    return data


def _concept(title: str, start: int | None, end: int | None, unique: int | None) -> dict[str, Any]:
    return {
        "title": title,
        "detail": "Based on the lecture excerpt: a quote.",
        "citations": [],
        "window_start_ms": start,
        "window_end_ms": end,
        "unique_signals": unique,
    }


async def test_canned_fake_drafts_lose_the_live_label(db: Database, make_lecture: MakeLecture) -> None:
    lecture = await make_lecture()
    canned = {"headline": "Lecture review", "concepts": [_concept("Key concept", None, None, None)]}
    real = {"headline": "Pressure and speed", "concepts": [_concept("Bernoulli", None, None, None)]}
    canned_id = await _insert_draft(db, lecture.id, canned, "live")
    real_id = await _insert_draft(db, lecture.id, real, "live")

    await db.execute((MIGRATIONS / "500_insight_provenance.sql").read_text())

    rows = await db.fetch(
        "SELECT id, source, generator_provider FROM insights WHERE id = ANY($1::uuid[])",
        [canned_id, real_id],
    )
    by_id = {row["id"]: (row["source"], row["generator_provider"]) for row in rows}
    assert by_id[canned_id] == ("template", "fake")
    assert by_id[real_id] == ("live", None)


async def test_a_window_that_names_no_moment_is_cleared(db: Database, make_lecture: MakeLecture) -> None:
    lecture = await make_lecture()
    await db.execute(
        """
        INSERT INTO confusion_clusters (lecture_id, start_ms, end_ms, peak_intensity, unique_tokens)
        VALUES ($1, 104310, 125275, 0.6, 7)
        """,
        lecture.id,
    )
    payload = {
        "headline": "Lecture review",
        "concepts": [
            _concept("Quote span", 9000, 18000, 3),
            _concept("Real moment", 104310, 125275, 7),
            _concept("No window", None, None, None),
        ],
    }
    insight_id = await _insert_draft(db, lecture.id, payload, "template")
    sql = (MIGRATIONS / "501_draft_signal_windows.sql").read_text()

    await db.execute(sql)
    await db.execute(sql)

    concepts = (await _payload(db, insight_id))["concepts"]
    assert [concept["title"] for concept in concepts] == ["Quote span", "Real moment", "No window"]
    assert (concepts[0]["window_start_ms"], concepts[0]["window_end_ms"], concepts[0]["unique_signals"]) == (None, None, None)
    assert (concepts[1]["window_start_ms"], concepts[1]["window_end_ms"], concepts[1]["unique_signals"]) == (104310, 125275, 7)
    assert concepts[2]["window_start_ms"] is None
    assert concepts[0]["detail"] == "Based on the lecture excerpt: a quote."
