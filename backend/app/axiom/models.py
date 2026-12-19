from __future__ import annotations

import html
from collections.abc import Mapping
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Discriminator, Field, Tag

from app.axiom.textnorm import normalize_text

Source = Literal["live", "prebaked", "template"]

INVALID_CITATION_SHAPE = "Citation has an invalid shape."


class AxiomModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TranscriptCitation(AxiomModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    kind: Literal["transcript"] = "transcript"
    segment_id: UUID
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    quote: str = Field(min_length=1, max_length=200)


class DocumentCitation(AxiomModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    kind: Literal["document"] = "document"
    segment_id: UUID
    material_id: UUID
    page: int = Field(ge=1)
    quote: str = Field(min_length=1, max_length=200)


def _citation_tag(value: object) -> str:
    kind = value.get("kind") if isinstance(value, Mapping) else getattr(value, "kind", None)
    return "document" if kind == "document" else "transcript"


# A missing `kind` means transcript: citations stored before documents existed stay valid.
Citation = Annotated[
    Annotated[TranscriptCitation, Tag("transcript")] | Annotated[DocumentCitation, Tag("document")],
    Discriminator(_citation_tag),
]


def _quote_problem(segment_id: UUID, quote: str) -> str | None:
    if not quote:
        return f"Citation {segment_id} has an empty quote."
    if len(quote) > 200:
        return f"Citation {segment_id} quote exceeds 200 characters."
    return None


class TranscriptSegment(AxiomModel):
    kind: Literal["transcript"] = "transcript"
    segment_id: UUID = Field(default_factory=uuid4)
    lecture_id: UUID
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=8_000)

    def context_tag(self) -> str:
        return (
            f'<segment id="{self.segment_id}" start_ms="{self.start_ms}" end_ms="{self.end_ms}">'
            f"\n{html.escape(self.text)}\n</segment>"
        )

    def sort_key(self) -> tuple[int, str, int, int, str]:
        return (0, "", self.start_ms, self.end_ms, str(self.segment_id))

    def in_window(self, start_ms: int, end_ms: int) -> bool:
        return self.start_ms <= end_ms and self.end_ms >= start_ms

    def verify(self, raw: Mapping[str, object]) -> TranscriptCitation | str:
        try:
            start = int(str(raw["start_ms"]))
            end = int(str(raw["end_ms"]))
            # Context is HTML-escaped in prompts. A model may copy that spelling
            # (`&#x27;` for an apostrophe), so accept and canonicalize it back to
            # the raw lecture/document characters before the substring check.
            quote = html.unescape(str(raw["quote"]).strip())
        except (KeyError, TypeError, ValueError):
            return INVALID_CITATION_SHAPE
        problem = _quote_problem(self.segment_id, quote)
        if problem is not None:
            return problem
        if start < self.start_ms or end > self.end_ms or end < start:
            return f"Citation {self.segment_id} timestamps are inconsistent."
        if normalize_text(quote) not in normalize_text(self.text):
            return f"Citation {self.segment_id} quote is not in the transcript."
        return TranscriptCitation(
            segment_id=self.segment_id, start_ms=start, end_ms=end, quote=quote
        )


class DocumentFragment(AxiomModel):
    kind: Literal["document"] = "document"
    segment_id: UUID = Field(default_factory=uuid4)
    lecture_id: UUID
    material_id: UUID
    page: int = Field(ge=1)
    ordinal: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=8_000)

    def context_tag(self) -> str:
        return (
            f'<document_page id="{self.segment_id}" material_id="{self.material_id}" '
            f'page="{self.page}">\n{html.escape(self.text)}\n</document_page>'
        )

    def sort_key(self) -> tuple[int, str, int, int, str]:
        return (1, str(self.material_id), self.page, self.ordinal, str(self.segment_id))

    def in_window(self, start_ms: int, end_ms: int) -> bool:
        return False

    def verify(self, raw: Mapping[str, object]) -> DocumentCitation | str:
        """Accept a verbatim quote; a supplied page or material must match, never be fixed."""
        try:
            quote = html.unescape(str(raw["quote"]).strip())
            material = raw.get("material_id")
            page = raw.get("page")
            claimed_material = None if material is None else UUID(str(material))
            claimed_page = None if page is None else int(str(page))
        except (KeyError, TypeError, ValueError):
            return INVALID_CITATION_SHAPE
        problem = _quote_problem(self.segment_id, quote)
        if problem is not None:
            return problem
        if claimed_material is not None and claimed_material != self.material_id:
            return f"Citation {self.segment_id} material does not match the fragment."
        if claimed_page is not None and claimed_page != self.page:
            return f"Citation {self.segment_id} page does not match the fragment."
        if normalize_text(quote) not in normalize_text(self.text):
            return f"Citation {self.segment_id} quote is not in the document."
        return DocumentCitation(
            segment_id=self.segment_id,
            material_id=self.material_id,
            page=self.page,
            quote=quote,
        )


Fragment = TranscriptSegment | DocumentFragment


class RetrievalContext(AxiomModel):
    lecture_id: UUID
    focus_offset_ms: int = Field(ge=0)
    window_start_ms: int = Field(ge=0)
    window_end_ms: int = Field(ge=0)
    temporal_segments: list[TranscriptSegment]
    semantic_segments: list[TranscriptSegment | DocumentFragment] = Field(default_factory=list)
    retrieval_similarity: float | None = Field(default=None, ge=0, le=1)
    raw_similarity: float | None = None
    evidence_sufficient: bool = True
    degraded: bool = False

    def fragments(self) -> list[Fragment]:
        """Every fragment once, in `sort_key` order: what the prompt and the validator see."""
        unique: dict[str, Fragment] = {}
        for fragment in [*self.temporal_segments, *self.semantic_segments]:
            unique.setdefault(str(fragment.segment_id), fragment)
        return sorted(unique.values(), key=lambda fragment: fragment.sort_key())

    def timed(self) -> list[TranscriptSegment]:
        """Transcript fragments only, for code that reasons about time."""
        return [
            fragment for fragment in self.fragments() if isinstance(fragment, TranscriptSegment)
        ]


class ValidationResult(AxiomModel):
    schema_ok: bool
    citations_ok: bool
    answer_leak: bool
    grounded_score: float = Field(ge=0, le=1)
    attempts: int = Field(ge=1)
    fallback_used: bool = False
    details: list[str] = Field(default_factory=list)


class SocraticTurn(AxiomModel):
    kind: Literal["mcq", "question", "reflection", "refusal"]
    text: str
    citations: list[Citation] = Field(default_factory=list)
    options: list[dict[str, str]] = Field(default_factory=list)
    stage_complete: bool = False
    state_token: str | None = None
    validation: ValidationResult | None = None
    source: Source = "template"


class GapCard(AxiomModel):
    card_id: UUID = Field(default_factory=uuid4)
    moment_id: str
    concept_title: str
    front: str
    back_quote: str
    back_citation: Citation
    difficulty: Literal[1, 2, 3] = 1
    source: Source = "template"


class Insight(AxiomModel):
    insight_id: UUID = Field(default_factory=uuid4)
    lecture_id: UUID
    kind: Literal["brief_next", "handoff"]
    audience: Literal["professor", "seminar_leader"]
    status: Literal["pending_approval", "approved", "rejected", "edited", "published"]
    headline: str
    read_time_sec: int = Field(le=60)
    concepts: list[dict[str, object]] = Field(default_factory=list)
    task: dict[str, object] | None = None
    validation: ValidationResult
    source: Source = "template"
    created_at: datetime
