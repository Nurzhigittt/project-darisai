from __future__ import annotations

import secrets
import uuid

import pytest
from app.axiom.engine import AxiomEngine
from app.axiom.models import RetrievalContext, TranscriptSegment
from app.config import Settings
from app.realtime.connection import ConnectionManager
from app.schemas.axiom import ReplayExcerptsRequest, ReplayStartRequest
from pydantic import ValidationError

from tests.conftest import make_settings


def _production(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "environment": "production",
        "app_base_url": "https://daris.example",
        "public_ws_url": "wss://daris.example/ws",
        "auto_seed": False,
        "jwt_secret": secrets.token_hex(32),
        "token_signing_secret": secrets.token_hex(32),
        "rate_limit_secret": secrets.token_hex(32),
        "cors_origins": "https://daris.example",
        "ws_allowed_origins": "https://daris.example",
    }
    values.update(overrides)
    return Settings(**values)


def test_production_requires_wss_public_endpoint() -> None:
    assert _production().public_ws_url == "wss://daris.example/ws"
    with pytest.raises(ValidationError, match="PUBLIC_WS_URL"):
        _production(public_ws_url="ws://daris.example/ws")
    with pytest.raises(ValidationError, match="PUBLIC_WS_URL"):
        _production(public_ws_url="wss://daris.example/ws?token=leak")


def test_production_requires_three_independent_secrets() -> None:
    repeated = secrets.token_hex(32)
    with pytest.raises(ValidationError, match="distinct"):
        _production(jwt_secret=repeated, token_signing_secret=repeated)
    with pytest.raises(ValidationError, match="entropy"):
        _production(jwt_secret="x" * 64)


@pytest.mark.parametrize(
    "payload",
    [
        {"lecture_id": str(uuid.uuid4()), "flagged_offsets_ms": [10**30]},
    ],
)
def test_replay_offsets_have_an_upper_bound(payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        ReplayStartRequest.model_validate(payload)
    with pytest.raises(ValidationError):
        ReplayExcerptsRequest.model_validate(
            {"lecture_id": payload["lecture_id"], "offsets_ms": [10**30]}
        )


def test_websocket_admission_has_global_and_per_ip_caps() -> None:
    manager = ConnectionManager()

    async def scenario() -> None:
        assert await manager.try_admit("a", max_total=2, max_per_ip=2)
        assert await manager.try_admit("a", max_total=2, max_per_ip=2)
        assert not await manager.try_admit("a", max_total=2, max_per_ip=2)
        await manager.release_admission("a")
        assert await manager.try_admit("b", max_total=2, max_per_ip=2)
        assert not await manager.try_admit("c", max_total=2, max_per_ip=2)
        await manager.release_admission("a")
        await manager.release_admission("b")

    # The unit test runner has no event loop of its own; asyncio.run is safe here.
    import asyncio

    asyncio.run(scenario())


class _UnsupportedClaimLLM:
    async def complete_json(
        self, *, system_prompt: str, user_prompt: str, timeout_seconds: float = 4.0
    ) -> dict[str, object]:
        return {
            "kind": "question",
            "text": "Why does the moon consist of cheese and float above the ocean?",
            "citations": [
                {
                    "segment_id": "11111111-1111-4111-8111-111111111111",
                    "start_ms": 0,
                    "end_ms": 10_000,
                    "quote": "Pressure falls when flow speeds up.",
                }
            ],
            "options": [],
            "stage_complete": False,
        }


async def test_valid_citation_does_not_override_failed_groundedness() -> None:
    segment = TranscriptSegment(
        segment_id=uuid.UUID("11111111-1111-4111-8111-111111111111"),
        lecture_id=uuid.UUID("22222222-2222-4222-8222-222222222222"),
        start_ms=0,
        end_ms=10_000,
        text="Pressure falls when flow speeds up.",
    )
    context = RetrievalContext(
        lecture_id=segment.lecture_id,
        focus_offset_ms=0,
        window_start_ms=0,
        window_end_ms=10_000,
        temporal_segments=[segment],
    )
    turn = await AxiomEngine(make_settings(), _UnsupportedClaimLLM()).turn(
        context=context,
        moment_id="moment",
        stage="socratic",
        history=[],
        student_input={"text": "Why?"},
        language="en",
        turn_number=1,
    )
    assert turn.kind in {"question", "reflection"}
    assert turn.source == "template"
    assert turn.validation is not None
    assert turn.validation.fallback_used is True
    assert turn.validation.grounded_score < 0.8


def test_model_can_copy_html_escaped_punctuation_from_the_prompt() -> None:
    segment = TranscriptSegment(
        lecture_id=uuid.uuid4(),
        start_ms=0,
        end_ms=10_000,
        text="Bernoulli's principle & <flow> holds.",
    )
    context = RetrievalContext(
        lecture_id=segment.lecture_id,
        focus_offset_ms=0,
        window_start_ms=0,
        window_end_ms=10_000,
        temporal_segments=[segment],
    )
    from app.axiom.validators import DeterministicCitationValidator

    citations, errors = DeterministicCitationValidator().validate_and_canonicalize(
        citations=[
            {
                "segment_id": str(segment.segment_id),
                "start_ms": 0,
                "end_ms": 10_000,
                "quote": "Bernoulli&#x27;s principle &amp; &lt;flow&gt; holds.",
            }
        ],
        context=context,
    )
    assert not errors
    assert citations[0].quote == "Bernoulli's principle & <flow> holds."
