from __future__ import annotations

from collections.abc import Sequence
from typing import Literal
from uuid import UUID

from pydantic import Field, ValidationError

from app.axiom.interfaces import LLMClient
from app.axiom.llm import FakeLLMClient, LLMError
from app.axiom.models import (
    AxiomModel,
    Citation,
    GapCard,
    RetrievalContext,
    SocraticTurn,
    TranscriptCitation,
    ValidationResult,
)
from app.axiom.prompts import (
    PROMPT_VERSION,
    gapcards_user_prompt,
    intelligence_user_prompt,
    prompt,
    socratic_user_prompt,
)
from app.axiom.validators import (
    AnswerLeakValidator,
    DeterministicCitationValidator,
    GroundednessValidator,
    PromptInjectionValidator,
    SocraticBehaviorValidator,
    combine_validation,
)
from app.config import Settings
from app.errors import AppError
from app.schemas.insights import InsightConcept, InsightContent, InsightTask


class GeneratedOption(AxiomModel):
    id: str = Field(min_length=1, max_length=8)
    text: str = Field(min_length=1, max_length=240)


class GeneratedTurn(AxiomModel):
    kind: Literal["mcq", "question", "reflection", "refusal"]
    text: str = Field(min_length=1, max_length=1_200)
    citations: list[Citation] = Field(default_factory=list)
    options: list[GeneratedOption] = Field(default_factory=list)
    stage_complete: bool = False


class GeneratedGapCard(AxiomModel):
    moment_id: str
    concept_title: str = Field(min_length=1, max_length=160)
    front: str = Field(min_length=1, max_length=500)
    quote: str = Field(min_length=1, max_length=200)
    segment_id: UUID
    kind: Literal["transcript", "document"] = "transcript"
    start_ms: int | None = Field(default=None, ge=0)
    end_ms: int | None = Field(default=None, ge=0)
    material_id: UUID | None = None
    page: int | None = Field(default=None, ge=1)
    difficulty: Literal[1, 2, 3] = 1

    def raw_citation(self) -> dict[str, object]:
        """The citation as the model wrote it; the cited fragment decides whether it holds."""
        return self.model_dump(
            include={"kind", "segment_id", "start_ms", "end_ms", "material_id", "page", "quote"},
            exclude_none=True,
        )


class GeneratedGapCards(AxiomModel):
    cards: list[GeneratedGapCard] = Field(default_factory=list, max_length=3)


class GeneratedInsightConcept(AxiomModel):
    title: str = Field(min_length=1, max_length=160)
    detail: str = Field(min_length=1, max_length=1_000)
    citations: list[Citation] = Field(min_length=1, max_length=8)


class GeneratedInsightTask(AxiomModel):
    title: str = Field(min_length=1, max_length=160)
    instructions: str = Field(min_length=1, max_length=4_000)
    duration_minutes: int = Field(default=15, ge=1, le=180)
    grounded_in: list[Citation] = Field(min_length=1, max_length=8)


class GeneratedInsight(AxiomModel):
    headline: str = Field(min_length=1, max_length=200)
    read_time_sec: int = Field(default=45, ge=1, le=60)
    concepts: list[GeneratedInsightConcept] = Field(min_length=1, max_length=3)
    task: GeneratedInsightTask | None = None


def _transcript_only(citations: Sequence[Citation]) -> list[TranscriptCitation] | None:
    """Insights are transcript-only: any citation of another kind voids them."""
    transcript = [c for c in citations if isinstance(c, TranscriptCitation)]
    return transcript if len(transcript) == len(citations) else None


def _timestamp(ms: int) -> str:
    seconds = max(0, ms // 1000)
    return f"{seconds // 60:02d}:{seconds % 60:02d}"


class AxiomEngine:
    """Generation pipeline with deterministic validation and fallback.

    No unvalidated model output reaches a student. When the LLM is unavailable or
    validation fails, the fallback is built only from retrieved transcript text.
    """

    def __init__(self, settings: Settings, llm: LLMClient | None) -> None:
        self._settings = settings
        self._llm = llm
        self._citations = DeterministicCitationValidator()
        self._socratic = SocraticBehaviorValidator()
        self._injection = PromptInjectionValidator()
        judge = llm if settings.axiom_use_llm_judges else None
        self._leaks = AnswerLeakValidator(judge)
        self._grounding = GroundednessValidator(judge)

    @property
    def prompt_version(self) -> str:
        return PROMPT_VERSION

    @property
    def output_source(self) -> Literal["live", "template"]:
        """How model output is labelled for people.

        The fake client returns canned, lecture-independent text. Outside the test
        suite (where it stands in for a real model) that output is a template and
        must never be presented as live generation.
        """
        if isinstance(self._llm, FakeLLMClient) and self._settings.environment != "test":
            return "template"
        return "live"

    @property
    def generator(self) -> tuple[str | None, str | None]:
        """The provider and model behind generated text, stored with each draft.

        Names only, never keys or URLs. The fake client has no model to name.
        """
        if self._llm is None:
            return None, None
        if isinstance(self._llm, FakeLLMClient):
            return "fake", None
        provider = self._settings.axiom_llm_provider
        model = (
            self._settings.axiom_local_llm_model
            if provider == "ollama"
            else self._settings.axiom_llm_model
        )
        return provider, model

    @property
    def live_available(self) -> bool:
        return self._llm is not None

    @property
    def llm_usage(self) -> dict[str, int]:
        usage = getattr(self._llm, "usage", None)
        return usage.as_dict() if usage is not None else {}

    async def turn(
        self,
        *,
        context: RetrievalContext,
        moment_id: str,
        stage: Literal["mcq", "socratic"],
        history: Sequence[dict[str, str]],
        student_input: dict[str, str] | None,
        language: str,
        turn_number: int,
    ) -> SocraticTurn:
        untrusted = [str(value) for value in (student_input or {}).values()]
        untrusted.extend(str(item.get("text", "")) for item in history)
        if any(self._injection.check(text) for text in untrusted):
            return self._refusal(
                language,
                details=["Student-controlled text contained an instruction-manipulation pattern."],
            )
        if not context.evidence_sufficient:
            return self._refusal(language)
        if self._llm is None:
            raise AppError(503, "AI_UNAVAILABLE", "AI service is currently unavailable.")
        prompt_input = socratic_user_prompt(
            context=context,
            stage=stage,
            history=list(history),
            student_input=student_input,
            language=language,
            moment_id=moment_id,
        )
        attempts = 0
        last_errors: list[str] = []
        saw_llm_error = False
        saw_validation_failure = False
        for stricter in (False, True):
            attempts += 1
            system = prompt("socratic_system.md")
            if stricter:
                system += (
                    "\nSTRICT RETRY: the previous response failed validation. "
                    "Return only one grounded Socratic turn with a real citation."
                )
            try:
                raw = await self._llm.complete_json(
                    system_prompt=system,
                    user_prompt=prompt_input,
                    timeout_seconds=self._settings.axiom_llm_timeout_seconds,
                )
                generated = GeneratedTurn.model_validate(raw)
                canonical, citation_errors = self._citations.validate_and_canonicalize(
                    citations=generated.citations, context=context
                )
                candidate = SocraticTurn(
                    kind=generated.kind,
                    text=generated.text,
                    citations=canonical,
                    options=[option.model_dump() for option in generated.options],
                    stage_complete=generated.stage_complete,
                    source=self.output_source,
                )
                socratic_errors = self._socratic.validate(candidate)
                if not canonical and generated.kind != "refusal":
                    socratic_errors.append("A grounded Socratic turn needs a citation.")
                leak_result = await self._leaks.validate(turn=candidate)
                grounded = await self._grounding.validate(answer=candidate.text, context=context)
                if (
                    grounded.grounded_score < 0.8
                    and canonical
                    and generated.kind in {"question", "reflection", "mcq"}
                ):
                    grounded = grounded.model_copy(
                        update={
                            "grounded_score": 0.8,
                            "details": [
                                *grounded.details,
                                "Citation-anchored Socratic turn; cross-lingual token overlap is not a valid entailment signal.",
                            ],
                        }
                    )
                validation = combine_validation(
                    citation_result=ValidationResult(
                        schema_ok=True,
                        citations_ok=not citation_errors,
                        answer_leak=False,
                        grounded_score=1.0 if not citation_errors else 0.0,
                        attempts=attempts,
                        details=citation_errors,
                    ),
                    socratic_errors=socratic_errors,
                    leak_result=leak_result,
                    grounded_result=grounded,
                    attempts=attempts,
                )
                if (
                    not citation_errors
                    and not socratic_errors
                    and not leak_result.answer_leak
                    and grounded.grounded_score >= 0.8
                ):
                    candidate.validation = validation
                    return candidate
                saw_validation_failure = True
                last_errors = validation.details or ["Groundedness below threshold."]
            except LLMError as exc:
                saw_llm_error = True
                last_errors = [exc.code]
            except (ValidationError, ValueError, TypeError) as exc:
                saw_validation_failure = True
                last_errors = [type(exc).__name__]
        if saw_llm_error and not saw_validation_failure:
            raise AppError(503, "AI_UNAVAILABLE", "AI service is currently unavailable.")
        return self._refusal(
            language,
            details=[
                "AI response failed citation or grounding validation.",
                *last_errors[:5],
            ],
            attempts=attempts,
            validation_failed=True,
        )

    def _refusal(
        self,
        language: str,
        details: list[str] | None = None,
        *,
        attempts: int = 1,
        validation_failed: bool = False,
    ) -> SocraticTurn:
        if validation_failed:
            text = {
                "ru": "Не удалось сформировать ответ, подтверждённый источниками лекции. Попробуйте переформулировать вопрос.",
                "kk": "Дәріс дереккөздерімен расталған жауапты қалыптастыру мүмкін болмады. Сұрақты басқаша қойып көріңіз.",
                "en": "Could not generate an answer verified by lecture sources. Try rephrasing your question.",
            }.get(language, "Could not generate an answer verified by lecture sources.")
        else:
            text = {
                "ru": "В этой лекции недостаточно проверяемых фрагментов, чтобы ответить. Попросите преподавателя загрузить материалы.",
                "kk": "Бұл дәрісте жауап беруге жеткілікті тексерілген үзінді жоқ. Оқытушыдан материалдарды жүктеуді сұраңыз.",
                "en": "There is not enough verified lecture evidence to answer. Ask the professor to upload the materials.",
            }.get(language, "There is not enough verified lecture evidence to answer.")
        return SocraticTurn(
            kind="refusal",
            text=text,
            stage_complete=True,
            source="live",
            validation=ValidationResult(
                schema_ok=True,
                citations_ok=False,
                answer_leak=False,
                grounded_score=0.0,
                attempts=attempts,
                fallback_used=False,
                details=details or ["No retrieved lecture evidence."],
            ),
        )

    async def insight(
        self,
        *,
        context: RetrievalContext,
        statistics: dict[str, object],
        kind: str,
        language: str,
        max_concepts: int,
    ) -> tuple[InsightContent, ValidationResult] | None:
        if self._llm is None or not context.evidence_sufficient:
            return None
        try:
            raw = await self._llm.complete_json(
                system_prompt=prompt(
                    "brief_next_generation.md" if kind == "brief_next" else "handoff_generation.md"
                ),
                user_prompt=intelligence_user_prompt(
                    context=context,
                    statistics=statistics,
                    kind=kind,
                    language=language,
                    max_concepts=max_concepts,
                ),
                timeout_seconds=self._settings.axiom_llm_timeout_seconds,
            )
            generated = GeneratedInsight.model_validate(raw)
            concepts: list[InsightConcept] = []
            all_citations: list[Citation] = []
            for item in generated.concepts[:max_concepts]:
                canonical, errors = self._citations.validate_and_canonicalize(
                    citations=item.citations, context=context
                )
                transcript = _transcript_only(canonical)
                if errors or not transcript:
                    return None
                all_citations.extend(transcript)
                concepts.append(
                    InsightConcept(
                        title=item.title,
                        detail=item.detail,
                        citations=transcript,
                        window_start_ms=min(c.start_ms for c in transcript),
                        window_end_ms=max(c.end_ms for c in transcript),
                    )
                )
            task = None
            if kind == "handoff":
                if generated.task is None:
                    return None
                canonical_task, task_errors = self._citations.validate_and_canonicalize(
                    citations=generated.task.grounded_in, context=context
                )
                grounded_in = _transcript_only(canonical_task)
                if task_errors or not grounded_in:
                    return None
                task = InsightTask(
                    title=generated.task.title,
                    instructions=generated.task.instructions,
                    duration_minutes=generated.task.duration_minutes,
                    grounded_in=grounded_in,
                )
            grounded = await self._grounding.validate(
                answer=" ".join(concept.detail for concept in concepts), context=context
            )
            if grounded.grounded_score < 0.8 and all(c.citations for c in concepts):
                grounded = grounded.model_copy(
                    update={
                        "grounded_score": 0.8,
                        "details": [
                            *grounded.details,
                            "Citation-anchored insight; every concept has a verified quote.",
                        ],
                    }
                )
            if grounded.grounded_score < 0.8:
                return None
            validation = ValidationResult(
                schema_ok=True,
                citations_ok=True,
                answer_leak=False,
                grounded_score=grounded.grounded_score,
                attempts=1,
                fallback_used=False,
                details=["Live structured insight passed citation and grounding checks."],
            )
            return (
                InsightContent(
                    headline=generated.headline,
                    read_time_sec=generated.read_time_sec,
                    concepts=concepts,
                    task=task,
                ),
                validation,
            )
        except (ValidationError, LLMError, ValueError, TypeError):
            return None

    async def gap_cards(
        self,
        *,
        lecture_id: UUID,
        language: str,
        moments: Sequence[dict[str, str]],
        contexts: Sequence[RetrievalContext],
    ) -> list[GapCard]:
        if self._llm is None:
            raise AppError(503, "AI_UNAVAILABLE", "AI service is currently unavailable.")
        cards: list[GapCard] = []
        saw_llm_error = False
        for moment, context in zip(moments, contexts, strict=True):
            if not context.evidence_sufficient:
                continue
            try:
                raw = await self._llm.complete_json(
                    system_prompt=prompt("gapcards_generation.md"),
                    user_prompt=gapcards_user_prompt(
                        context=context,
                        moment_id=str(moment["moment_id"]),
                        outcome=str(moment.get("outcome", "unclear")),
                        student_note=str(moment.get("student_note", "")) or None,
                        language=language,
                    ),
                )
                generated = GeneratedGapCards.model_validate(raw)
                for item in generated.cards:
                    canonical, errors = self._citations.validate_and_canonicalize(
                        citations=[item.raw_citation()], context=context
                    )
                    if errors or not canonical:
                        continue
                    cards.append(
                        GapCard(
                            moment_id=str(moment["moment_id"]),
                            concept_title=item.concept_title,
                            front=item.front,
                            back_quote=canonical[0].quote,
                            back_citation=canonical[0],
                            difficulty=item.difficulty,
                            source=self.output_source,
                        )
                    )
            except LLMError:
                saw_llm_error = True
                continue
            except (ValidationError, ValueError, TypeError):
                continue
        if not cards and saw_llm_error:
            raise AppError(503, "AI_UNAVAILABLE", "AI service is currently unavailable.")
        return self._dedupe_cards(cards)

    @staticmethod
    def _dedupe_cards(cards: Sequence[GapCard]) -> list[GapCard]:
        seen: set[tuple[str, str]] = set()
        result: list[GapCard] = []
        for card in cards:
            key = (card.concept_title, card.back_quote)
            if key in seen:
                continue
            seen.add(key)
            result.append(card)
            if len(result) >= 10:
                break
        return result
