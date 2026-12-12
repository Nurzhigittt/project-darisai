from __future__ import annotations

import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any, Literal

import pytest
from app.axiom.embeddings import EmbeddingError, FakeEmbeddingProvider
from app.axiom.models import DocumentFragment, TranscriptSegment
from app.axiom.retrieval import TemporalRetriever
from app.db import Database
from prometheus_client import REGISTRY

from tests.conftest import LectureRef, make_settings
from tests.support.materials import insert_fragment, insert_material

MakeLecture = Callable[..., Awaitable[LectureRef]]
DOC_TEXT = "Isolation levels trade anomalies for throughput"
QUERY = "isolation levels anomalies"


class FailingEmbeddings:
    async def embed_query(self, text: str) -> list[float]:
        raise EmbeddingError("embedding backend is down")


def retriever(db: Database, embeddings: Any = None, **overrides: object) -> TemporalRetriever:
    return TemporalRetriever(
        db, make_settings(**overrides), embeddings or FakeEmbeddingProvider()
    )


async def mixed_lecture(db: Database, make_lecture: MakeLecture) -> tuple[LectureRef, Any]:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    for ordinal, text in enumerate(["Welcome to the database course.", "Transactions group work."]):
        await insert_fragment(
            db, lecture_id=lecture.id, ordinal=ordinal, start_ms=ordinal * 1_000,
            end_ms=ordinal * 1_000 + 900, text=text,
        )
    await insert_fragment(
        db, lecture_id=lecture.id, kind="document", material_id=material, page=4, ordinal=0,
        start_ms=None, end_ms=None, text=DOC_TEXT,
    )
    return lecture, material


async def run(
    target: TemporalRetriever, lecture: LectureRef, scope: Literal["all", "transcript"] = "all"
) -> Any:
    return await target.retrieve(
        lecture_id=lecture.id, focus_offset_ms=0, query=QUERY, scope=scope
    )


async def test_pdf_fragment_is_retrieved_by_a_lexical_query(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture, material = await mixed_lecture(db, make_lecture)
    context = await run(retriever(db), lecture)
    documents = [f for f in context.semantic_segments if isinstance(f, DocumentFragment)]
    assert [(d.page, d.material_id, d.text) for d in documents] == [(4, material, DOC_TEXT)]
    assert not any(isinstance(f, DocumentFragment) for f in context.temporal_segments)
    assert context.evidence_sufficient


async def test_pdf_only_lecture_has_evidence_but_no_timeline(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    await insert_fragment(
        db, lecture_id=lecture.id, kind="document", material_id=material, page=1, ordinal=0,
        start_ms=None, end_ms=None, text=DOC_TEXT,
    )
    context = await run(retriever(db), lecture)
    assert context.temporal_segments == []
    assert context.semantic_segments
    assert context.evidence_sufficient


async def test_transcript_scope_excludes_documents(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture, _ = await mixed_lecture(db, make_lecture)
    context = await run(retriever(db), lecture, scope="transcript")
    assert not any(isinstance(f, DocumentFragment) for f in context.fragments())
    assert all(isinstance(f, TranscriptSegment) for f in context.fragments())


async def test_another_lectures_documents_never_appear(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture_a, _ = await mixed_lecture(db, make_lecture)
    lecture_b, material_b = await mixed_lecture(db, make_lecture)
    context = await run(retriever(db), lecture_a)
    assert context.fragments()
    assert all(f.lecture_id == lecture_a.id for f in context.fragments())
    assert material_b not in {getattr(f, "material_id", None) for f in context.fragments()}
    assert lecture_b.id != lecture_a.id


async def test_embedding_outage_still_returns_documents_lexically(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture, _ = await mixed_lecture(db, make_lecture)
    context = await run(retriever(db, FailingEmbeddings()), lecture)
    assert context.degraded
    assert any(isinstance(f, DocumentFragment) for f in context.semantic_segments)


async def test_dense_only_mode_returns_documents(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    vector = (await FakeEmbeddingProvider().embed_passages([DOC_TEXT]))[0]
    await insert_fragment(
        db, lecture_id=lecture.id, kind="document", material_id=material, page=2, ordinal=0,
        start_ms=None, end_ms=None, text=DOC_TEXT, embedding=vector,
    )
    target = retriever(db, axiom_retrieval_mode="dense", axiom_similarity_floor=0)
    context = await target.retrieve(
        lecture_id=lecture.id, focus_offset_ms=0, query=DOC_TEXT
    )
    assert [type(f) for f in context.semantic_segments] == [DocumentFragment]


def truncated_total() -> float:
    return REGISTRY.get_sample_value("daris_retrieval_truncated_total") or 0.0


async def test_exceeding_the_cap_is_flagged_not_silent(
    db: Database, make_lecture: MakeLecture, caplog: pytest.LogCaptureFixture
) -> None:
    target = retriever(db, axiom_max_transcript_segments=5)
    exact = await make_lecture()
    over = await make_lecture()
    for lecture, count in ((exact, 5), (over, 8)):
        for ordinal in range(count):
            await insert_fragment(
                db, lecture_id=lecture.id, ordinal=ordinal, start_ms=ordinal * 1_000,
                end_ms=ordinal * 1_000 + 900, text=f"secret lecture words {ordinal}",
            )
    before = truncated_total()
    with caplog.at_level(logging.INFO, logger="daris.retrieval"):
        context = await run(target, exact)
    assert not context.degraded
    assert truncated_total() == before
    assert not [r for r in caplog.records if r.name == "daris.retrieval"]

    with caplog.at_level(logging.INFO, logger="daris.retrieval"):
        context = await run(target, over)
    assert context.degraded
    assert truncated_total() == before + 1
    records = [r for r in caplog.records if r.name == "daris.retrieval"]
    assert [getattr(r, "event", None) for r in records] == ["retrieval_truncated"]
    assert "secret" not in records[0].getMessage()
    assert getattr(records[0], "component", None) == "axiom"


async def test_scale_1500_transcript_and_600_document_fragments_are_all_visible(
    db: Database, make_lecture: MakeLecture
) -> None:
    lecture = await make_lecture()
    material = await insert_material(db, lecture_id=lecture.id)
    transcript = [
        (lecture.id, "transcript", None, None, i, i * 1_000, i * 1_000 + 900,
         f"transcript sentence number {i} about databases")
        for i in range(1_500)
    ]
    documents = [
        (lecture.id, "document", material, 1 + i // 4, i, None, None,
         "slide text zyxwvutoken marker" if i == 417 else f"slide paragraph {i} about indexes")
        for i in range(600)
    ]
    await db.executemany(
        """
        INSERT INTO transcript_segments
            (lecture_id, kind, material_id, page, ordinal, start_ms, end_ms, text)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        """,
        [*transcript, *documents],
    )
    target = retriever(db)
    started = time.perf_counter()
    context = await target.retrieve(
        lecture_id=lecture.id, focus_offset_ms=0, query="zyxwvutoken", top_k=4
    )
    elapsed = time.perf_counter() - started
    assert not context.degraded
    best = context.semantic_segments[0]
    assert isinstance(best, DocumentFragment)
    assert "zyxwvutoken" in best.text
    assert elapsed < 2.0, f"retrieve over 1500+600 fragments took {elapsed:.3f} s"
    print(f"SCALE_WALL_TIME {elapsed:.3f}")
