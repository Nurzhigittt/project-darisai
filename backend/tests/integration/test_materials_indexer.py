from __future__ import annotations

import random
import sys
from collections.abc import Awaitable, Callable, Sequence
from typing import Any
from uuid import UUID

import pytest
from app.axiom.embeddings import EmbeddingError, FakeEmbeddingProvider
from app.axiom.transcript import TranscriptService
from app.config import Settings
from app.db import Database
from app.materials.claim import Claim
from app.materials.indexer import Indexer
from app.materials.types import (
    DraftFragment,
    Extraction,
    LeaseLost,
    MaterialWarning,
    Page,
    TimeRange,
)

from tests.conftest import LectureRef
from tests.support.materials import insert_material

MakeLecture = Callable[..., Awaitable[LectureRef]]


class RaisingEmbeddings(FakeEmbeddingProvider):
    async def embed_passages(self, texts: Sequence[str]) -> list[list[float]]:
        raise EmbeddingError("provider down")


class ShortEmbeddings(FakeEmbeddingProvider):
    async def embed_passages(self, texts: Sequence[str]) -> list[list[float]]:
        return [[0.1, 0.2, 0.3] for _ in texts]


def pages(*texts: str) -> Extraction:
    return Extraction(
        tuple(DraftFragment(text, Page(index)) for index, text in enumerate(texts, start=1))
    )


async def claimed(
    db: Database, make_lecture: MakeLecture, kind: str = "pdf", **columns: object
) -> Claim:
    lecture = await make_lecture()
    await insert_material(db, lecture_id=lecture.id, kind=kind, language="en", **columns)
    claim = await Claim.acquire(db, worker_id="w", lease_seconds=120, max_attempts=4)
    assert claim is not None
    return claim


async def fragments(db: Database, material_id: UUID) -> list[dict[str, Any]]:
    return await db.fetch(
        "SELECT * FROM transcript_segments WHERE material_id = $1 ORDER BY ordinal", material_id
    )


async def test_replace_inserts_ordered_fragments_with_their_locators(
    db: Database, make_lecture: MakeLecture
) -> None:
    claim = await claimed(db, make_lecture)
    extraction = Extraction(
        pages("alpha text", "beta text", "gamma text").fragments,
        (MaterialWarning("SCANNED_PAGES_SKIPPED", (4,)),),
    )
    result = await Indexer(db, FakeEmbeddingProvider()).replace(claim, extraction)
    assert (result.fragment_count, result.embedded_count, result.degraded) == (3, 3, False)
    assert result.embedding_model == "fake/test-embedding/v1"
    rows = await fragments(db, claim.material_id)
    assert [row["ordinal"] for row in rows] == [0, 1, 2]
    assert [row["page"] for row in rows] == [1, 2, 3]
    assert [row["text"] for row in rows] == ["alpha text", "beta text", "gamma text"]
    for row in rows:
        assert row["kind"] == "document"
        assert row["source"] == "pdf"
        assert row["language"] == "en"
        assert row["lecture_id"] == claim.lecture_id
        assert row["content_hash"] is None
        assert row["start_ms"] is None
        assert row["embedding"] is not None
        assert row["embedding_model"] == "fake/test-embedding/v1"
        assert row["embedding_updated_at"] is not None
    material = await db.fetchrow("SELECT * FROM materials WHERE id = $1", claim.material_id)
    assert material is not None
    assert (material["fragment_count"], material["embedded_count"]) == (3, 3)
    assert material["degraded"] is False
    assert material["warnings"] == [{"code": "SCANNED_PAGES_SKIPPED", "pages": [4]}]
    assert material["checkpoint"]["indexed"] == {"fragments": 3}
    assert claim.checkpoint["indexed"] == {"fragments": 3}


async def test_time_range_drafts_become_transcript_fragments(
    db: Database, make_lecture: MakeLecture, settings: Settings
) -> None:
    claim = await claimed(db, make_lecture, kind="audio")
    extraction = Extraction(
        (
            DraftFragment("first words", TimeRange(0, 1500)),
            DraftFragment("second words", TimeRange(1500, 3000)),
        )
    )
    await Indexer(db, FakeEmbeddingProvider()).replace(claim, extraction)
    rows = await fragments(db, claim.material_id)
    assert [(row["kind"], row["source"]) for row in rows] == [("transcript", "audio")] * 2
    service = TranscriptService(db, settings, FakeEmbeddingProvider(), None)
    segments, _ = await service.get_transcript(claim.lecture_id)
    assert [(s.start_ms, s.end_ms, s.text) for s in segments] == [
        (0, 1500, "first words"),
        (1500, 3000, "second words"),
    ]


async def test_second_replace_leaves_exactly_the_new_set(
    db: Database, make_lecture: MakeLecture
) -> None:
    claim = await claimed(db, make_lecture)
    indexer = Indexer(db, FakeEmbeddingProvider())
    await indexer.replace(claim, pages("old one", "old two", "old three"))
    first_ids = {row["id"] for row in await fragments(db, claim.material_id)}
    await indexer.replace(claim, pages("new one", "new two"))
    rows = await fragments(db, claim.material_id)
    assert [row["text"] for row in rows] == ["new one", "new two"]
    assert not first_ids & {row["id"] for row in rows}
    material = await db.fetchrow("SELECT fragment_count FROM materials WHERE id = $1", claim.material_id)
    assert material is not None and material["fragment_count"] == 2


async def test_failed_replace_keeps_the_previous_fragments(
    db: Database, make_lecture: MakeLecture
) -> None:
    claim = await claimed(db, make_lecture)
    await Indexer(db, FakeEmbeddingProvider()).replace(claim, pages("keep one", "keep two"))
    with pytest.raises(Exception, match="dimension"):
        await Indexer(db, ShortEmbeddings()).replace(claim, pages("x", "y", "z"))
    rows = await fragments(db, claim.material_id)
    assert [row["text"] for row in rows] == ["keep one", "keep two"]
    material = await db.fetchrow("SELECT fragment_count FROM materials WHERE id = $1", claim.material_id)
    assert material is not None and material["fragment_count"] == 2


async def test_embedding_failure_degrades_instead_of_failing(
    db: Database, make_lecture: MakeLecture
) -> None:
    claim = await claimed(db, make_lecture)
    result = await Indexer(db, RaisingEmbeddings()).replace(claim, pages("a text", "b text"))
    assert (result.fragment_count, result.embedded_count) == (2, 0)
    assert result.degraded is True and result.embedding_model is None
    rows = await fragments(db, claim.material_id)
    assert len(rows) == 2
    assert all(row["embedding"] is None and row["embedding_model"] is None for row in rows)
    material = await db.fetchrow("SELECT * FROM materials WHERE id = $1", claim.material_id)
    assert material is not None
    assert material["degraded"] is True and material["embedded_count"] == 0
    assert {"code": "EMBEDDINGS_UNAVAILABLE", "pages": []} in material["warnings"]


async def test_replace_after_lease_loss_changes_nothing(
    db: Database, make_lecture: MakeLecture
) -> None:
    claim = await claimed(db, make_lecture)
    await db.execute("UPDATE materials SET locked_by = 'someone-else' WHERE id = $1", claim.material_id)
    with pytest.raises(LeaseLost):
        await Indexer(db, FakeEmbeddingProvider()).replace(claim, pages("a text"))
    assert await fragments(db, claim.material_id) == []


async def test_replace_for_a_deleted_material_changes_nothing(
    db: Database, make_lecture: MakeLecture
) -> None:
    claim = await claimed(db, make_lecture)
    await db.execute("DELETE FROM materials WHERE id = $1", claim.material_id)
    with pytest.raises(LeaseLost):
        await Indexer(db, FakeEmbeddingProvider()).replace(claim, pages("a text"))
    count = await db.fetchval(
        "SELECT count(*) FROM transcript_segments WHERE lecture_id = $1", claim.lecture_id
    )
    assert count == 0


async def test_replace_rejects_an_empty_extraction(
    db: Database, make_lecture: MakeLecture
) -> None:
    claim = await claimed(db, make_lecture)
    with pytest.raises(ValueError):
        await Indexer(db, FakeEmbeddingProvider()).replace(claim, Extraction(()))


@pytest.mark.skipif(
    sys.platform == "win32",
    reason="wall-clock performance test calibrated for Linux CI; Docker Desktop on Windows is slower",
)
async def test_replace_indexes_a_large_material_within_the_statement_timeout(
    db: Database, make_lecture: MakeLecture
) -> None:
    # One INSERT of every fragment into the HNSW-indexed table outran the pool's 10 s
    # command timeout from about 5,000 fragments; 6,000 leaves a margin. Random words give
    # unclustered vectors, the costly case for the index; a draft is about 900 characters.
    claim = await claimed(db, make_lecture)
    words = random.Random(7)
    vocabulary = [f"word{index}" for index in range(5000)]
    drafts = tuple(
        DraftFragment(" ".join(words.choices(vocabulary, k=110)), Page(index // 10 + 1))
        for index in range(6000)
    )
    result = await Indexer(db, FakeEmbeddingProvider()).replace(claim, Extraction(drafts))
    assert (result.fragment_count, result.embedded_count) == (6000, 6000)
    count = await db.fetchval(
        "SELECT count(*) FROM transcript_segments WHERE material_id = $1", claim.material_id
    )
    assert count == 6000
