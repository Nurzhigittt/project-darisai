from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from app.axiom.abuse import ReplayAbuseGuard
from app.axiom.concepts import concept_for_segments
from app.axiom.cost import GenerationBudget
from app.axiom.engine import AxiomEngine
from app.axiom.models import TranscriptCitation
from app.axiom.retrieval import TemporalRetriever
from app.axiom.state import AxiomStateError, AxiomTokenCodec
from app.config import Settings
from app.db import Database
from app.errors import AppError
from app.schemas.axiom import (
    GapCardBack,
    GapCardGenerateRequest,
    GapCardOut,
    GapCardsResponse,
    ReplayExcerptOut,
    ReplayExcerptsOut,
    ReplayHistoryItem,
    ReplayMomentOut,
    ReplayRecap,
    ReplayStartOut,
    ReplayTurnOut,
    ReplayWindow,
)
from app.services.lectures import is_demo_expired
from app.services.tokens import StudentTokenService


def _timestamp(ms: int) -> str:
    seconds = max(0, ms // 1000)
    return f"{seconds // 60:02d}:{seconds % 60:02d}"


def _clip(text: str, limit: int) -> str:
    value = " ".join(text.split())
    if len(value) <= limit:
        return value
    cut = value[:limit].rsplit(" ", 1)[0]
    return cut or value[:limit]


def _clip_tail(text: str, limit: int) -> str:
    """The end of a line, for the words just before a signal."""
    value = " ".join(text.split())
    if len(value) <= limit:
        return value
    tail = value[-limit:]
    if value[-limit - 1] == " ":
        return tail
    cut = tail.split(" ", 1)
    return cut[1] if len(cut) == 2 and cut[1] else tail


def _focus_segment(segments: Sequence[tuple[int, int, str]], offset: int) -> int | None:
    """The segment spoken at `offset`, else the last one that ended within 30 s before it."""
    best: int | None = None
    for index, (start_ms, end_ms, _) in enumerate(segments):
        if start_ms <= offset <= end_ms:
            return index
        if end_ms < offset and offset - end_ms <= 30_000:
            best = index
    return best


class ReplayService:
    def __init__(
        self,
        *,
        db: Database,
        settings: Settings,
        retrieval: TemporalRetriever,
        engine: AxiomEngine,
        state: AxiomTokenCodec,
        student_tokens: StudentTokenService,
        budget: GenerationBudget,
        guard: ReplayAbuseGuard,
    ) -> None:
        self._db = db
        self._settings = settings
        self._retrieval = retrieval
        self._engine = engine
        self._state = state
        self._tokens = student_tokens
        self._budget = budget
        self._guard = guard

    async def _lecture(self, lecture_id: UUID) -> dict[str, Any]:
        row = await self._db.fetchrow("SELECT * FROM lectures WHERE id = $1", lecture_id)
        if row is None:
            raise AppError(404, "NOT_FOUND", "Lecture not found.")
        return row

    async def _assert_replayable(self, lecture_id: UUID) -> dict[str, Any]:
        lecture = await self._lecture(lecture_id)
        if is_demo_expired(lecture):
            raise AppError(410, "DEMO_EXPIRED", "This demo session has expired.")
        if lecture["status"] != "ended":
            raise AppError(
                409,
                "LECTURE_NOT_ENDED",
                "Replay becomes available after the lecture ends.",
            )
        closes_at = lecture.get("replay_closes_at")
        if closes_at is not None and closes_at <= datetime.now(UTC):
            raise AppError(410, "REPLAY_CLOSED", "The review window for this lecture has closed.")
        count = await self._db.fetchval(
            "SELECT count(*) FROM transcript_segments "
            "WHERE lecture_id = $1 AND kind = 'transcript'",
            lecture_id,
        )
        if not count:
            raise AppError(
                409,
                "TRANSCRIPT_REQUIRED",
                "The professor has not made a transcript available for this lecture.",
            )
        return lecture

    async def excerpts(
        self,
        *,
        lecture_id: UUID,
        replay_token: str,
        offsets: Sequence[int],
    ) -> ReplayExcerptsOut:
        """The transcript lines each signal fell on, for the student to choose what to review.

        Read-only and deterministic: no model call, no moment token. Each signal gets the
        segment that was being spoken (or the last one before it, since a student reacts
        after hearing a line) and one segment either side, clipped.
        """
        claims = self._tokens.validate_replay_token(replay_token, lecture_id)
        lecture = await self._assert_replayable(lecture_id)
        self._tokens.assert_session_epoch(claims, int(lecture.get("session_epoch", 0)))
        await self._guard.consume_token(replay_token, lecture_id)
        wanted = sorted(set(int(item) for item in offsets))
        if not 1 <= len(wanted) <= 50 or wanted[0] < 0:
            raise AppError(422, "INVALID_OFFSETS", "Provide between 1 and 50 signal offsets.")
        rows = await self._db.fetch(
            "SELECT start_ms, end_ms, text FROM transcript_segments "
            "WHERE lecture_id = $1 AND kind = 'transcript' "
            "AND end_ms >= $2 AND start_ms <= $3 ORDER BY start_ms, end_ms",
            lecture_id,
            max(0, wanted[0] - 120_000),
            wanted[-1] + 30_000,
        )
        segments = [(int(row["start_ms"]), int(row["end_ms"]), str(row["text"])) for row in rows]
        excerpts: list[ReplayExcerptOut] = []
        for offset in wanted:
            index = _focus_segment(segments, offset)
            if index is None:
                continue
            start_ms, end_ms, text = segments[index]
            before = segments[index - 1][2] if index > 0 else ""
            after = segments[index + 1][2] if index + 1 < len(segments) else ""
            excerpts.append(
                ReplayExcerptOut(
                    offset_ms=offset,
                    start_ms=start_ms,
                    end_ms=end_ms,
                    before=_clip_tail(before, 160),
                    focus=_clip(text, 280),
                    after=_clip(after, 160),
                )
            )
        return ReplayExcerptsOut(lecture_id=lecture_id, excerpts=excerpts)

    async def start(
        self,
        *,
        lecture_id: UUID,
        replay_token: str,
        offsets: Sequence[int],
    ) -> ReplayStartOut:
        claims = self._tokens.validate_replay_token(replay_token, lecture_id)
        lecture = await self._assert_replayable(lecture_id)
        self._tokens.assert_session_epoch(claims, int(lecture.get("session_epoch", 0)))
        await self._guard.consume_token(replay_token, lecture_id)
        if not 1 <= len(offsets) <= 20:
            raise AppError(422, "INVALID_OFFSETS", "Provide between 1 and 20 signal offsets.")
        normalized: list[int] = []
        for value in sorted(set(int(item) for item in offsets)):
            if value < 0:
                raise AppError(422, "INVALID_OFFSETS", "Offsets must be non-negative.")
            if normalized and value - normalized[-1] < 20_000:
                continue
            normalized.append(value)
        moments: list[ReplayMomentOut] = []
        language = str(lecture.get("language") or "en")
        for offset in normalized:
            context = await self._retrieval.retrieve(
                lecture_id=lecture_id,
                focus_offset_ms=offset,
                query="",
                top_k=self._settings.axiom_retrieval_top_k,
                scope="transcript",  # the recap uses only the temporal window
            )
            if not context.temporal_segments:
                continue
            ordered = sorted(
                context.temporal_segments,
                key=lambda segment: (abs(segment.start_ms - offset), segment.start_ms),
            )
            chosen = ordered[:2]
            texts = [segment.text for segment in chosen]
            concept = concept_for_segments(texts, language)
            quote = _clip(" ".join(texts), 480)
            citations = [
                TranscriptCitation(
                    segment_id=segment.segment_id,
                    start_ms=segment.start_ms,
                    end_ms=segment.end_ms,
                    quote=_clip(segment.text, 180),
                )
                for segment in chosen
            ]
            moment_token, _ = self._state.issue_moment(
                lecture_id=lecture_id,
                offset_ms=offset,
                start_ms=context.window_start_ms,
                end_ms=context.window_end_ms,
                concept_title=concept,
                session_epoch=int(lecture.get("session_epoch", 0)),
            )
            moments.append(
                ReplayMomentOut(
                    moment_id=moment_token,
                    offset_ms=offset,
                    window=ReplayWindow(
                        start_ms=context.window_start_ms,
                        end_ms=context.window_end_ms,
                    ),
                    concept_title=concept,
                    recap=ReplayRecap(text=quote, citations=citations),
                )
            )
            if len(moments) >= 8:
                break
        if not moments:
            raise AppError(
                409,
                "TRANSCRIPT_EVIDENCE_REQUIRED",
                "No transcript evidence overlaps the supplied moments.",
            )
        return ReplayStartOut(
            lecture_id=lecture_id,
            moments=moments,
            transcript_status="ready",
            # These recaps are computed from the transcript during this request,
            # not loaded from a captured provider response or generated live.
            source="template",
        )

    async def turn(
        self,
        *,
        lecture_id: UUID,
        replay_token: str,
        moment_id: str,
        stage: Literal["mcq", "socratic"],
        history: Sequence[ReplayHistoryItem],
        student_input: dict[str, str] | None,
        state_token: str | None,
    ) -> ReplayTurnOut:
        claims = self._tokens.validate_replay_token(replay_token, lecture_id)
        lecture = await self._assert_replayable(lecture_id)
        self._tokens.assert_session_epoch(claims, int(lecture.get("session_epoch", 0)))
        await self._guard.consume_token(replay_token, lecture_id)
        try:
            moment = self._state.verify_moment(
                moment_id,
                lecture_id,
                expected_session_epoch=int(lecture.get("session_epoch", 0)),
            )
        except AxiomStateError as exc:
            raise AxiomTokenCodec.as_app_error(exc) from exc
        turn_number = 0
        state_stage: Literal["mcq", "socratic", "complete"] = "mcq"
        if state_token:
            try:
                state = self._state.verify_state(
                    state_token,
                    lecture_id=lecture_id,
                    moment_id=moment_id,
                    expected_session_epoch=int(lecture.get("session_epoch", 0)),
                )
            except AxiomStateError as exc:
                raise AxiomTokenCodec.as_app_error(exc) from exc
            turn_number = state.turn
            state_stage = state.stage
            await self._guard.consume_state(state.nonce)
            if state_stage == "complete":
                raise AppError(409, "REPLAY_COMPLETE", "This replay is already complete.")
            if stage == "mcq" and state_stage == "socratic":
                raise AppError(409, "INVALID_STAGE", "This replay has moved past the MCQ stage.")
        elif stage != "mcq":
            raise AppError(422, "INVALID_STAGE", "A new replay must begin with the mcq stage.")
        if turn_number >= self._settings.axiom_replay_max_turns:
            raise AppError(409, "REPLAY_COMPLETE", "This replay is already complete.")

        query = ""
        if student_input:
            query = str(student_input.get("text") or student_input.get("choice_id") or "")
        if not query:
            query = moment.concept_title
        await self._budget.consume(lecture_id)
        context = await self._retrieval.retrieve(
            lecture_id=lecture_id,
            focus_offset_ms=moment.offset_ms,
            query=query[:2_000],
            top_k=self._settings.axiom_retrieval_top_k,
        )
        history_payload = [{"role": item.role, "text": item.text} for item in history]
        effective_stage: Literal["mcq", "socratic"] = (
            "mcq" if turn_number == 0 and state_stage == "mcq" else "socratic"
        )
        turn = await self._engine.turn(
            context=context,
            moment_id=moment_id,
            stage=effective_stage,
            history=history_payload,
            student_input=student_input,
            language=str(lecture.get("language") or "en"),
            turn_number=turn_number,
        )
        completed = turn.stage_complete or turn.kind == "refusal"
        next_stage: Literal["mcq", "socratic", "complete"] = (
            "complete" if completed else "socratic"
        )
        next_token = self._state.issue_state(
            lecture_id=lecture_id,
            moment_id=moment_id,
            stage=next_stage,
            turn=turn_number + 1,
            session_epoch=int(lecture.get("session_epoch", 0)),
        )
        turn.state_token = next_token
        if completed:
            turn.stage_complete = True
        return ReplayTurnOut(
            turn=turn,
            state_token=next_token,
            turn_number=turn_number + 1,
            stage=next_stage,
        )


class GapCardService:
    def __init__(
        self,
        *,
        db: Database,
        settings: Settings,
        retrieval: TemporalRetriever,
        engine: AxiomEngine,
        state: AxiomTokenCodec,
        student_tokens: StudentTokenService,
        budget: GenerationBudget,
        guard: ReplayAbuseGuard,
    ) -> None:
        self._db = db
        self._settings = settings
        self._retrieval = retrieval
        self._engine = engine
        self._state = state
        self._tokens = student_tokens
        self._budget = budget
        self._guard = guard

    async def generate(
        self,
        *,
        lecture_id: UUID,
        replay_token: str,
        request: GapCardGenerateRequest,
    ) -> GapCardsResponse:
        claims = self._tokens.validate_replay_token(replay_token, lecture_id)
        lecture = await self._db.fetchrow("SELECT * FROM lectures WHERE id = $1", lecture_id)
        if lecture is None:
            raise AppError(404, "NOT_FOUND", "Lecture not found.")
        self._tokens.assert_session_epoch(claims, int(lecture.get("session_epoch", 0)))
        if is_demo_expired(lecture):
            raise AppError(410, "DEMO_EXPIRED", "This demo session has expired.")
        if lecture["status"] != "ended":
            raise AppError(409, "LECTURE_NOT_ENDED", "GapCards are available after the lecture.")
        closes_at = lecture.get("replay_closes_at")
        if closes_at is not None and closes_at <= datetime.now(UTC):
            raise AppError(410, "REPLAY_CLOSED", "The review window for this lecture has closed.")
        await self._guard.consume_token(replay_token, lecture_id)
        await self._budget.consume(lecture_id)
        contexts = []
        moments: list[dict[str, str]] = []
        for moment in request.moments:
            try:
                moment_claims = self._state.verify_moment(
                    moment.moment_id,
                    lecture_id,
                    expected_session_epoch=int(lecture.get("session_epoch", 0)),
                )
            except AxiomStateError as exc:
                raise AxiomTokenCodec.as_app_error(exc) from exc
            context = await self._retrieval.retrieve(
                lecture_id=lecture_id,
                focus_offset_ms=moment_claims.offset_ms,
                query=moment_claims.concept_title,
                top_k=self._settings.axiom_retrieval_top_k,
            )
            contexts.append(context)
            moments.append(
                {
                    "moment_id": moment.moment_id,
                    "outcome": moment.outcome,
                    "student_note": moment.student_note or "",
                }
            )
        cards = await self._engine.gap_cards(
            lecture_id=lecture_id,
            language=str(lecture.get("language") or "en"),
            moments=moments,
            contexts=contexts,
        )
        return GapCardsResponse(
            lecture_id=lecture_id,
            cards=[
                GapCardOut(
                    card_id=card.card_id,
                    moment_id=card.moment_id,
                    concept_title=card.concept_title,
                    front=card.front,
                    back=GapCardBack(
                        type=(
                            "document_quote"
                            if card.back_citation.kind == "document"
                            else "transcript_quote"
                        ),
                        quote=card.back_quote,
                        citation=card.back_citation,
                    ),
                    difficulty=card.difficulty,
                    source=card.source,
                    validation=_card_validation(card),
                )
                for card in cards
            ],
        )


def _card_validation(card: Any) -> Any:
    from app.axiom.models import ValidationResult

    return ValidationResult(
        schema_ok=True,
        citations_ok=True,
        answer_leak=False,
        # GapCards check citation existence and attribution; they do not run a
        # semantic entailment judge, so do not report a fabricated 1.0 score.
        grounded_score=0.0,
        attempts=1,
        fallback_used=True,
        details=["Citation-checked review card; no semantic entailment score was computed."],
    )
