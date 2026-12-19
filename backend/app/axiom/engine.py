from __future__ import annotations

from collections.abc import Sequence
from typing import Literal
from uuid import UUID

from pydantic import Field, ValidationError

from app.axiom.concepts import concept_title
from app.axiom.interfaces import LLMClient
from app.axiom.llm import FakeLLMClient, LLMError
from app.axiom.models import (
    AxiomModel,
    Citation,
    DocumentCitation,
    DocumentFragment,
    GapCard,
    RetrievalContext,
    SocraticTurn,
    TranscriptCitation,
    TranscriptSegment,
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


def _clip(text: str, limit: int = 180) -> str:
    value = " ".join(text.split())
    if len(value) <= limit:
        return value
    cut = value[:limit].rsplit(" ", 1)[0]
    return cut or value[:limit]


def _first_evidence(context: RetrievalContext) -> tuple[TranscriptSegment | DocumentFragment, str] | None:
    fragments = [fragment for fragment in context.fragments() if fragment.text.strip()]
    if not fragments:
        return None
    focus = context.focus_offset_ms

    def distance(fragment: TranscriptSegment | DocumentFragment) -> tuple[float, int]:
        if isinstance(fragment, TranscriptSegment):
            return (float(abs(fragment.start_ms - focus)), fragment.start_ms)
        return (float(10**12), fragment.page * 100_000 + fragment.ordinal)

    fragment = min(fragments, key=distance)
    return fragment, _clip(fragment.text)


def _evidence_citation(
    fragment: TranscriptSegment | DocumentFragment, quote: str
) -> TranscriptCitation | DocumentCitation:
    if isinstance(fragment, DocumentFragment):
        return DocumentCitation(
            segment_id=fragment.segment_id,
            material_id=fragment.material_id,
            page=fragment.page,
            quote=quote,
        )
    return TranscriptCitation(
        segment_id=fragment.segment_id,
        start_ms=fragment.start_ms,
        end_ms=fragment.end_ms,
        quote=quote,
    )


def _template_validation(citation: Citation | None) -> ValidationResult:
    return ValidationResult(
        schema_ok=True,
        citations_ok=citation is not None,
        answer_leak=False,
        grounded_score=0.0,
        attempts=1,
        fallback_used=True,
        details=["Deterministic template built from a verified quote; no semantic entailment score was computed."],
    )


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
        self._leaks = AnswerLeakValidator(judge, settings.axiom_llm_timeout_seconds)
        self._grounding = GroundednessValidator(judge, settings.axiom_llm_timeout_seconds)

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

    def _unsafe_context(self, context: RetrievalContext) -> bool:
        return any(self._injection.check(fragment.text) for fragment in context.fragments())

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
        if self._unsafe_context(context) or any(self._injection.check(text) for text in untrusted):
            return self._refusal(
                language,
                details=["Untrusted text contained an instruction-manipulation pattern."],
            )
        if not context.evidence_sufficient:
            return self._refusal(language)
        if self._llm is None:
            return self._template_turn(context, language, turn_number)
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
                last_errors = validation.details or ["Groundedness below threshold."]
            except LLMError as exc:
                last_errors = [exc.code]
            except (ValidationError, ValueError, TypeError) as exc:
                last_errors = [type(exc).__name__]
        fallback = self._template_turn(context, language, turn_number)
        if fallback.validation is not None and fallback.validation.citations_ok:
            fallback.validation = fallback.validation.model_copy(
                update={
                    "attempts": attempts,
                    "details": [
                        "Live output was unavailable or failed validation; deterministic quote-based template used.",
                        *last_errors[:5],
                    ],
                }
            )
        return fallback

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
            source="template",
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

    def _template_turn(
        self, context: RetrievalContext, language: str, turn_number: int
    ) -> SocraticTurn:
        evidence = _first_evidence(context)
        if evidence is None:
            return self._refusal(language)
        fragment, quote = evidence
        citation = _evidence_citation(fragment, quote)
        start = fragment.start_ms if isinstance(fragment, TranscriptSegment) else 0
        end = fragment.end_ms if isinstance(fragment, TranscriptSegment) else 0
        if turn_number >= self._settings.axiom_replay_max_turns - 1:
            text = {
                "ru": f"Вернёмся к фрагменту «{quote}». Что изменилось в вашем понимании после этого разговора?",
                "kk": f"«{quote}» үзіндісіне оралайық. Бұл әңгімеден кейін түсінігіңізде не өзгерді?",
                "en": f"Let us return to “{quote}”. What changed in your understanding after this conversation?",
            }.get(language, f"Let us return to “{quote}”. What changed in your understanding?")
            return SocraticTurn(
                kind="reflection",
                text=text,
                citations=[citation],
                stage_complete=True,
                source="template",
                validation=_template_validation(citation),
            )
        when = f"{_timestamp(start)}–{_timestamp(end)}, " if isinstance(fragment, TranscriptSegment) else ""
        text = {
            "ru": f"Преподаватель сказал {when}«{quote}». Как бы вы объяснили эту мысль своими словами и почему она следует из примера?",
            "kk": f"Оқытушы {when}«{quote}» деді. Бұл ойды өз сөзіңізбен қалай түсіндіресіз және ол мысалдан неге шығады?",
            "en": f"At {when}the lecturer said: “{quote}”. How would you explain this idea in your own words, and why does it follow from the example?",
        }.get(language, f"At {when}the lecturer said: “{quote}”. How would you explain this idea in your own words?")
        return SocraticTurn(
            kind="question",
            text=text,
            citations=[citation],
            source="template",
            validation=_template_validation(citation),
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
        if self._llm is None or not context.evidence_sufficient or self._unsafe_context(context):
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
            # Score fields independently so a supported paragraph cannot mask a bad title.
            fields = [generated.headline]
            for concept in concepts:
                fields.extend([concept.title, concept.detail])
            if task:
                fields.extend([task.title, task.instructions])
            minimum = 1.0
            for field in fields:
                if self._injection.check(field):
                    return None
                grounded = await self._grounding.validate(answer=field, context=context)
                if not grounded.grounded_score >= 0.8:
                    return None
                minimum = min(minimum, grounded.grounded_score)
            validation = ValidationResult(
                schema_ok=True,
                citations_ok=True,
                answer_leak=False,
                grounded_score=minimum,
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
        cards: list[GapCard] = []
        if self._llm is not None:
            for moment, context in zip(moments, contexts, strict=True):
                if (not context.evidence_sufficient or self._unsafe_context(context)
                        or self._injection.check(str(moment.get("student_note", "")))):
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
                        timeout_seconds=self._settings.axiom_llm_timeout_seconds,
                    )
                    generated = GeneratedGapCards.model_validate(raw)
                    for item in generated.cards:
                        canonical, errors = self._citations.validate_and_canonicalize(
                            citations=[item.raw_citation()], context=context
                        )
                        if errors or not canonical:
                            continue
                        if self._injection.check(item.front) or self._injection.check(item.concept_title):
                            continue
                        title_check = await self._grounding.validate(answer=item.concept_title, context=context)
                        front_check = await self._grounding.validate(answer=item.front, context=context)
                        if min(title_check.grounded_score, front_check.grounded_score) < 0.8:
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
                except (LLMError, ValidationError, ValueError, TypeError):
                    continue
        if not cards:
            cards = self._template_gap_cards(
                language=language, moments=moments, contexts=contexts
            )
        return self._dedupe_cards(cards)

    def _template_gap_cards(
        self,
        *,
        language: str,
        moments: Sequence[dict[str, str]],
        contexts: Sequence[RetrievalContext],
    ) -> list[GapCard]:
        cards: list[GapCard] = []
        for moment, context in zip(moments, contexts, strict=True):
            if self._unsafe_context(context):
                continue
            evidence = _first_evidence(context)
            if evidence is None:
                continue
            fragment, quote = evidence
            concept = concept_title(quote, language)
            front = {
                "ru": f"Что означает «{concept}» в этом фрагменте?",
                "kk": f"Бұл үзіндіде «{concept}» нені білдіреді?",
                "en": f"What does “{concept}” mean in this moment?",
            }.get(language, f"What does “{concept}” mean here?")
            cards.append(
                GapCard(
                    moment_id=str(moment["moment_id"]),
                    concept_title=concept,
                    front=front,
                    back_quote=quote,
                    back_citation=_evidence_citation(fragment, quote),
                    difficulty=2,
                    source="template",
                )
            )
        return cards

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
