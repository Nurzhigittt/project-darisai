"""Embedding a material's draft fragments and swapping them in under the claim's fence."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from pydantic import JsonValue

from app.axiom.embeddings import EmbeddingError
from app.db import Database
from app.materials.claim import Claim
from app.materials.types import Extraction, MaterialWarning, TimeRange

BATCH_SIZE = 64
# Rows per INSERT command. Every command runs under the pool's 10 s command timeout and
# HNSW insertion costs milliseconds a row, so one command for a whole large PDF times out.
INSERT_BATCH_SIZE = 500

_UPDATE_COUNTERS = """
UPDATE materials SET fragment_count = $2, embedded_count = $3, degraded = $4,
       warnings = $5::jsonb,
       checkpoint = checkpoint || jsonb_build_object(
           'indexed', jsonb_build_object('fragments', $2::int)),
       updated_at = now()
 WHERE id = $1
"""

_INSERT = """
INSERT INTO transcript_segments
    (lecture_id, material_id, kind, ordinal, page, start_ms, end_ms, text, embedding,
     language, source, embedding_model, embedding_updated_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10, $11, $12,
        CASE WHEN $9::vector IS NULL THEN NULL ELSE now() END)
"""


class PassageEmbedder(Protocol):
    model_version: str

    async def embed_passages(self, texts: Sequence[str]) -> list[list[float]]: ...


@dataclass(frozen=True)
class IndexResult:
    fragment_count: int
    embedded_count: int
    degraded: bool
    embedding_model: str | None


def _vector_literal(vector: Sequence[float]) -> str:
    return "[" + ",".join(f"{value:.8f}" for value in vector) + "]"


class Indexer:
    def __init__(self, db: Database, embeddings: PassageEmbedder) -> None:
        self._db = db
        self._embeddings = embeddings

    async def _embed(self, texts: list[str]) -> list[list[float]] | None:
        vectors: list[list[float]] = []
        try:
            for start in range(0, len(texts), BATCH_SIZE):
                batch = texts[start : start + BATCH_SIZE]
                vectors.extend(await self._embeddings.embed_passages(batch))
        except (EmbeddingError, OSError, RuntimeError, ValueError):
            return None
        return vectors if len(vectors) == len(texts) else None

    async def replace(self, claim: Claim, extraction: Extraction) -> IndexResult:
        drafts = extraction.fragments
        if not drafts:
            raise ValueError("an extraction must contain at least one fragment")
        vectors = await self._embed([draft.text for draft in drafts])
        degraded = vectors is None
        model = None if degraded else self._embeddings.model_version
        warnings: list[dict[str, JsonValue]] = [w.to_json() for w in extraction.warnings]
        if degraded:
            warnings.append(MaterialWarning("EMBEDDINGS_UNAVAILABLE").to_json())
        source = "audio" if claim.kind == "audio" else "pdf"
        rows: list[tuple[object, ...]] = []
        for ordinal, draft in enumerate(drafts):
            locator = draft.locator
            page: int | None = None
            start_ms: int | None = None
            end_ms: int | None = None
            if isinstance(locator, TimeRange):
                start_ms, end_ms = locator.start_ms, locator.end_ms
            else:
                page = locator.page
            rows.append(
                (
                    claim.lecture_id,
                    claim.material_id,
                    "document" if page is not None else "transcript",
                    ordinal,
                    page,
                    start_ms,
                    end_ms,
                    draft.text,
                    _vector_literal(vectors[ordinal]) if vectors is not None else None,
                    claim.language,
                    source,
                    model,
                )
            )
        async with self._db.transaction() as connection:
            await claim.fence(connection)
            await connection.execute(
                _UPDATE_COUNTERS,
                claim.material_id,
                len(drafts),
                0 if degraded else len(drafts),
                degraded,
                warnings,
            )
            await connection.execute(
                "DELETE FROM transcript_segments WHERE material_id = $1", claim.material_id
            )
            # Same transaction as the fence and the delete: the swap stays all-or-nothing.
            for start in range(0, len(rows), INSERT_BATCH_SIZE):
                await connection.executemany(_INSERT, rows[start : start + INSERT_BATCH_SIZE])
        claim.checkpoint["indexed"] = {"fragments": len(drafts)}
        return IndexResult(len(drafts), 0 if degraded else len(drafts), degraded, model)
