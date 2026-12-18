from __future__ import annotations

import hashlib
from collections.abc import Sequence
from uuid import UUID

from app.axiom.concepts import concept_title
from app.axiom.cost import GenerationBudget
from app.axiom.engine import AxiomEngine
from app.axiom.models import Citation, RetrievalContext, TranscriptCitation, ValidationResult
from app.axiom.retrieval import TemporalRetriever
from app.axiom.validators import DeterministicCitationValidator
from app.config import Settings
from app.db import Database
from app.errors import AppError
from app.schemas.axiom import IntelligenceGenerateResponse
from app.schemas.insights import (
    InsightConcept,
    InsightContent,
    InsightTask,
)
from app.schemas.lectures import ClusterOut
from app.services.analytics import AnalyticsService
from app.services.concepts import ConceptCatalogService
from app.services.insights import InsightService

# What to do with one moment, for a draft no language model wrote.
_CHECKLIST: dict[str, str] = {
    "en": (
        "1. Say the excerpt again in other words.\n"
        "2. Add one example or a quick sketch.\n"
        "3. Ask the room one check question."
    ),
    "ru": (
        "1. Перескажите фрагмент другими словами.\n"
        "2. Добавьте один пример или быстрый рисунок.\n"
        "3. Задайте аудитории один проверочный вопрос."
    ),
    "kk": (
        "1. Үзіндіні басқа сөзбен қайта айтыңыз.\n"
        "2. Бір мысал немесе жылдам сызба қосыңыз.\n"
        "3. Аудиторияға бір тексеру сұрағын қойыңыз."
    ),
}


def _moments_headline(count: int, language: str) -> str:
    if language == "ru":
        tail, tens = count % 10, count % 100
        word = (
            "момент"
            if tail == 1 and tens != 11
            else "момента"
            if 2 <= tail <= 4 and not 12 <= tens <= 14
            else "моментов"
        )
        return f"{count} {word}, к которым стоит вернуться"
    if language == "kk":
        return f"Қайта оралуға тұрарлық {count} сәт бар"
    return f"{count} {'moment' if count == 1 else 'moments'} worth revisiting"


def _clip(text: str, limit: int) -> str:
    value = " ".join(text.split())
    if len(value) <= limit:
        return value
    cut = value[:limit].rsplit(" ", 1)[0]
    return cut or value[:limit]


class IntelligenceService:
    """Adapter from deterministic Axiom evidence to P2's insight workflow.

    Counts and windows are read from PostgreSQL. Template wording is generated
    from those values and verified quotes. When a live LLM is configured, its
    structured output must pass citation and grounding checks before use.
    """

    def __init__(
        self,
        *,
        db: Database,
        settings: Settings,
        analytics: AnalyticsService,
        retrieval: TemporalRetriever,
        insights: InsightService,
        budget: GenerationBudget,
        axiom: AxiomEngine,
        concept_catalog: ConceptCatalogService,
    ) -> None:
        self._db = db
        self._settings = settings
        self._analytics = analytics
        self._retrieval = retrieval
        self._insights = insights
        self._budget = budget
        self._axiom = axiom
        self._concept_catalog = concept_catalog
        self._citations = DeterministicCitationValidator()

    async def generate(
        self,
        *,
        lecture_id: UUID,
        professor_id: UUID,
        kind: str,
        max_concepts: int,
    ) -> IntelligenceGenerateResponse:
        lecture = await self._db.fetchrow(
            "SELECT * FROM lectures WHERE id = $1 AND professor_id = $2",
            lecture_id,
            professor_id,
        )
        if lecture is None:
            raise AppError(404, "NOT_FOUND", "Lecture not found.")
        if lecture["status"] != "ended":
            raise AppError(
                409,
                "LECTURE_NOT_ENDED",
                "Teacher intelligence is generated after the lecture ends.",
            )
        clusters = await self._analytics.clusters_for_lecture(lecture_id, include_open=False)
        if not clusters:
            raise AppError(
                409,
                "INSUFFICIENT_EVIDENCE",
                "No persisted confusion cluster is available for this lecture.",
            )
        await self._budget.consume(lecture_id)
        language = str(lecture.get("language") or "en")
        concepts: list[InsightConcept] = []
        first_citations: list[Citation] = []
        all_segments = []
        seen_segments: set[str] = set()
        for cluster in clusters:
            if len(concepts) >= max_concepts:
                break
            context = await self._retrieval.retrieve(
                lecture_id=lecture_id,
                focus_offset_ms=cluster.start_ms,
                query="",
                top_k=self._settings.axiom_retrieval_top_k,
                scope="transcript",
            )
            if not context.temporal_segments:
                continue
            for candidate in context.temporal_segments:
                key = str(candidate.segment_id)
                if key not in seen_segments:
                    seen_segments.add(key)
                    all_segments.append(candidate)
            segment = min(
                context.temporal_segments,
                key=lambda item: (abs(item.start_ms - cluster.start_ms), item.start_ms),
            )
            quote = _clip(segment.text, 180)
            citation = TranscriptCitation(
                segment_id=segment.segment_id,
                start_ms=segment.start_ms,
                end_ms=segment.end_ms,
                quote=quote,
            )
            canonical, errors = self._citations.validate_and_canonicalize(
                citations=[citation.model_dump()], context=context
            )
            if errors or not canonical:
                continue
            concept = concept_title(segment.text, language)
            if any(item.title == concept for item in concepts):
                continue
            window_end = cluster.end_ms if cluster.end_ms is not None else cluster.start_ms
            # A plain checklist for one moment. The window, the count of distinct signals and
            # the quoted excerpt travel as their own fields, so the text does not repeat them.
            detail = _CHECKLIST.get(language, _CHECKLIST["en"])
            concepts.append(
                InsightConcept(
                    title=concept,
                    detail=detail,
                    citations=canonical,
                    window_start_ms=cluster.start_ms,
                    window_end_ms=window_end,
                    unique_signals=cluster.unique_tokens,
                )
            )
            if not first_citations:
                first_citations = canonical
        if not concepts:
            raise AppError(
                409,
                "INSUFFICIENT_EVIDENCE",
                "Clusters exist, but no transcript evidence overlaps them.",
            )
        accepted = int(lecture.get("accepted_signals") or 0)
        unique = lecture.get("unique_participants")
        stats = {
            "accepted_signals": accepted,
            "unique_participants": unique,
            "clusters": len(clusters),
            "concepts_selected": len(concepts),
        }
        headline = _moments_headline(len(concepts), language)
        words = sum(len(item.detail.split()) + len(item.title.split()) for item in concepts)
        read_time = max(20, min(60, words // 3 + 10))
        task = None
        if kind == "handoff":
            task = InsightTask(
                title={
                    "ru": f"Семинар: {concepts[0].title}",
                    "kk": f"Семинар: {concepts[0].title}",
                    "en": f"Seminar: {concepts[0].title}",
                }.get(language, f"Seminar: {concepts[0].title}"),
                instructions={
                    "ru": (
                        "1. Покажите фрагмент и попросите студентов объяснить его своими словами.\n"
                        "2. Сравните два объяснения и найдите, где теряется причинная связь.\n"
                        "3. Попросите привести один контрпример к упрощённой формулировке.\n"
                        "4. Вернитесь к цитате и сформулируйте условие применимости."
                    ),
                    "kk": (
                        "1. Үзіндіні көрсетіп, студенттерден оны өз сөзімен түсіндіруді сұраңыз.\n"
                        "2. Екі түсіндіруді салыстырып, себеп-салдар байланысы қай жерде үзілетінін табыңыз.\n"
                        "3. Жеңілдетілген тұжырымға қарсы мысал келтіруді сұраңыз.\n"
                        "4. Дәйексөзге оралып, қолданылу шартын тұжырымдаңыз."
                    ),
                    "en": (
                        "1. Show the excerpt and ask students to explain it in their own words.\n"
                        "2. Compare two explanations and locate where the causal link breaks.\n"
                        "3. Ask for one counterexample to the simplified formulation.\n"
                        "4. Return to the quote and state its conditions of applicability."
                    ),
                }.get(language, "Discuss the excerpt and ask for a counterexample."),
                duration_minutes=15,
                grounded_in=first_citations,
            )
        content = InsightContent(
            headline=headline,
            read_time_sec=read_time,
            concepts=concepts,
            task=task,
        )
        live_validation = ValidationResult(
            schema_ok=True,
            citations_ok=True,
            answer_leak=False,
            grounded_score=0.0,
            attempts=1,
            fallback_used=True,
            details=[
                "Deterministic checklist built from persisted moments and verbatim "
                "transcript quotes; no language model wrote this text."
            ],
        )
        source = "template"
        if self._axiom.live_available and all_segments:
            combined = RetrievalContext(
                lecture_id=lecture_id,
                focus_offset_ms=all_segments[0].start_ms,
                window_start_ms=min(segment.start_ms for segment in all_segments),
                window_end_ms=max(segment.end_ms for segment in all_segments),
                temporal_segments=all_segments,
            )
            live = await self._axiom.insight(
                context=combined,
                statistics=stats,
                kind=kind,
                language=language,
                max_concepts=max_concepts,
            )
            if live is not None:
                if self._axiom.output_source == "live":
                    content, live_validation = live
                    source = "live"
                    # "Signal window" must name the same persisted moment the lecture
                    # summary shows, not the span of the quoted transcript.
                    content = content.model_copy(
                        update={
                            "concepts": [
                                attach_signal_window(
                                    concept,
                                    clusters,
                                    before_ms=self._settings.axiom_before_ms,
                                    after_ms=self._settings.axiom_after_ms,
                                )
                                for concept in content.concepts
                            ]
                        }
                    )
                else:
                    live_validation = live[1].model_copy(
                        update={
                            "details": [
                                "Template: deterministic checklist retained because the "
                                "configured client is a canned stand-in, not live AI."
                            ]
                        }
                    )
        generator_provider, generator_model = (
            self._axiom.generator if source == "live" else (None, None)
        )
        validation: dict[str, object] = {
            **live_validation.model_dump(),
            "statistics": stats,
        }
        primary_concept = content.concepts[0].title if content.concepts else "Key idea"
        concept_canonical_id = await self._concept_catalog.resolve_or_create(
            UUID(str(lecture["course_id"])), primary_concept
        )
        generation_key = hashlib.sha256(
            (
                f"v1|{kind}|{lecture_id}|{max_concepts}|"
                + ",".join(str(cluster.cluster_id) for cluster in clusters)
            ).encode("utf-8")
        ).hexdigest()
        insight = await self._insights.create_generated(
            lecture_id=lecture_id,
            professor_id=professor_id,
            kind=kind,
            content=content,
            source=source,
            validation=validation,
            concept_canonical_id=concept_canonical_id,
            generation_key=generation_key,
            generator_provider=generator_provider,
            generator_model=generator_model,
        )
        return IntelligenceGenerateResponse(
            insight=insight,
            selection=f"persisted_clusters={len(clusters)}; selected={len(concepts)}",
            source=insight.source,
        )


def attach_signal_window(
    concept: InsightConcept,
    clusters: Sequence[ClusterOut],
    *,
    before_ms: int,
    after_ms: int,
) -> InsightConcept:
    """Bind a generated concept to the persisted cluster its evidence was retrieved for.

    Evidence is retrieved from ``[cluster.start - before_ms, cluster.start + after_ms]``,
    so a citation inside that range belongs to that cluster. Without a match the
    window is cleared rather than presenting the quote's time as a signal window.
    """
    if not concept.citations:
        return concept.model_copy(
            update={"window_start_ms": None, "window_end_ms": None, "unique_signals": None}
        )
    quote_start = min(citation.start_ms for citation in concept.citations)
    quote_end = max(citation.end_ms for citation in concept.citations)
    candidates = [
        cluster
        for cluster in clusters
        if quote_end >= cluster.start_ms - before_ms
        and quote_start <= (cluster.end_ms or cluster.start_ms) + after_ms
    ]
    if not candidates:
        return concept.model_copy(
            update={"window_start_ms": None, "window_end_ms": None, "unique_signals": None}
        )
    match = min(candidates, key=lambda cluster: (abs(cluster.start_ms - quote_start), cluster.start_ms))
    return concept.model_copy(
        update={
            "window_start_ms": match.start_ms,
            "window_end_ms": match.end_ms if match.end_ms is not None else match.start_ms,
            "unique_signals": match.unique_tokens,
        }
    )
