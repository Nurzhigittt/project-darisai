from __future__ import annotations

import uuid

from app.axiom.models import (
    DocumentCitation,
    DocumentFragment,
    RetrievalContext,
    SocraticTurn,
    TranscriptCitation,
    TranscriptSegment,
)
from app.axiom.validators import (
    AnswerLeakValidator,
    DeterministicCitationValidator,
    GroundednessValidator,
    SocraticBehaviorValidator,
)


def build_context() -> tuple[RetrievalContext, TranscriptSegment]:
    lecture_id = uuid.uuid4()
    segment = TranscriptSegment(
        lecture_id=lecture_id,
        start_ms=10_000,
        end_ms=20_000,
        text="Pressure falls when the flow speeds up in a narrow pipe.",
    )
    return (
        RetrievalContext(
            lecture_id=lecture_id,
            focus_offset_ms=15_000,
            window_start_ms=0,
            window_end_ms=30_000,
            temporal_segments=[segment],
        ),
        segment,
    )


def test_valid_citation_is_canonicalized() -> None:
    context, segment = build_context()
    validator = DeterministicCitationValidator()
    accepted, errors = validator.validate_and_canonicalize(
        citations=[
            {
                "segment_id": str(segment.segment_id),
                "start_ms": 10_000,
                "end_ms": 15_000,
                "quote": "Pressure falls when the flow speeds up",
            }
        ],
        context=context,
    )
    assert not errors
    assert accepted[0].segment_id == segment.segment_id
    assert accepted[0].quote == "Pressure falls when the flow speeds up"


def test_fabricated_citation_and_bad_timestamp_are_rejected() -> None:
    context, segment = build_context()
    validator = DeterministicCitationValidator()
    for data in (
        {
            "segment_id": str(uuid.uuid4()),
            "start_ms": 10_000,
            "end_ms": 15_000,
            "quote": "Pressure falls",
        },
        {
            "segment_id": str(segment.segment_id),
            "start_ms": 0,
            "end_ms": 15_000,
            "quote": "Pressure falls",
        },
        {
            "segment_id": str(segment.segment_id),
            "start_ms": 10_000,
            "end_ms": 15_000,
            "quote": "This sentence is not in the lecture.",
        },
    ):
        _, errors = validator.validate_and_canonicalize(citations=[data], context=context)
        assert errors


async def test_answer_leak_and_groundedness() -> None:
    context, segment = build_context()
    citation = TranscriptCitation(
        segment_id=segment.segment_id,
        start_ms=10_000,
        end_ms=20_000,
        quote="Pressure falls when the flow speeds up in a narrow pipe.",
    )
    leak = await AnswerLeakValidator().validate(
        turn=SocraticTurn(
            kind="question",
            text="The answer is 42. What did the lecturer mean?",
            citations=[citation],
        )
    )
    assert leak.answer_leak is True

    clean = await AnswerLeakValidator().validate(
        turn=SocraticTurn(
            kind="question",
            text="How would you explain the pressure change in your own words?",
            citations=[citation],
        )
    )
    assert clean.answer_leak is False

    grounded = await GroundednessValidator().validate(
        answer="Pressure falls when the flow speeds up in a narrow pipe.",
        context=context,
    )
    assert grounded.grounded_score >= 0.8


def test_socratic_mcq_structure_is_checked() -> None:
    validator = SocraticBehaviorValidator()
    valid = SocraticTurn(
        kind="mcq",
        text="Which relationship is described?",
        options=[
            {"id": "a", "text": "Pressure and speed"},
            {"id": "b", "text": "Only temperature"},
        ],
    )
    assert validator.validate(valid) == []

    invalid = SocraticTurn(
        kind="mcq",
        text="Which relationship is described?",
        options=[
            {"id": "a", "text": "Same"},
            {"id": "a", "text": "Same"},
        ],
    )
    assert validator.validate(invalid)


def _mixed_context() -> tuple[RetrievalContext, TranscriptSegment, DocumentFragment]:
    context, segment = build_context()
    document = DocumentFragment(
        lecture_id=context.lecture_id,
        material_id=uuid.uuid4(),
        page=4,
        ordinal=2,
        text="Bernoulli's equation holds along a streamline for inviscid flow.",
    )
    return context.model_copy(update={"semantic_segments": [document]}), segment, document


def test_citation_to_a_fragment_outside_the_context_is_rejected() -> None:
    context, segment, _ = _mixed_context()
    foreign_document = DocumentFragment(
        lecture_id=uuid.uuid4(),
        material_id=uuid.uuid4(),
        page=1,
        ordinal=0,
        text="Pressure falls when the flow speeds up in a narrow pipe.",
    )
    foreign_segment = TranscriptSegment(
        lecture_id=uuid.uuid4(), start_ms=10_000, end_ms=20_000, text=segment.text
    )
    accepted, errors = DeterministicCitationValidator().validate_and_canonicalize(
        citations=[
            {
                "kind": "document",
                "segment_id": str(foreign_document.segment_id),
                "material_id": str(foreign_document.material_id),
                "page": 1,
                "quote": "Pressure falls",
            },
            {
                "segment_id": str(foreign_segment.segment_id),
                "start_ms": 10_000,
                "end_ms": 15_000,
                "quote": "Pressure falls",
            },
        ],
        context=context,
    )
    assert accepted == []
    assert errors == [
        f"Citation {foreign_document.segment_id} is not in the retrieval context.",
        f"Citation {foreign_segment.segment_id} is not in the retrieval context.",
    ]


def test_transcript_citations_behave_exactly_as_before() -> None:
    context, segment = build_context()
    validator = DeterministicCitationValidator()
    sid = str(segment.segment_id)

    def run(data: dict[str, object]) -> tuple[list[object], list[str]]:
        accepted, errors = validator.validate_and_canonicalize(citations=[data], context=context)
        return list(accepted), errors

    accepted, errors = run(
        {"segment_id": sid, "start_ms": 11_000, "end_ms": 12_000, "quote": "  PRESSURE  falls "}
    )
    assert errors == []
    assert accepted == [
        TranscriptCitation(
            segment_id=segment.segment_id, start_ms=11_000, end_ms=12_000, quote="PRESSURE  falls"
        )
    ]
    expected = {
        "is not in the retrieval context.": {
            "segment_id": str(uuid.UUID(int=7)),
            "start_ms": 10_000,
            "end_ms": 15_000,
            "quote": "Pressure falls",
        },
        "has an empty quote.": {"segment_id": sid, "start_ms": 0, "end_ms": 15_000, "quote": "  "},
        "quote exceeds 200 characters.": {
            "segment_id": sid,
            "start_ms": 10_000,
            "end_ms": 15_000,
            "quote": "Pressure " * 30,
        },
        "timestamps are inconsistent.": {
            "segment_id": sid,
            "start_ms": 10_000,
            "end_ms": 25_000,
            "quote": "Pressure falls",
        },
        "quote is not in the transcript.": {
            "segment_id": sid,
            "start_ms": 10_000,
            "end_ms": 15_000,
            "quote": "Pressure rises",
        },
    }
    for suffix, data in expected.items():
        assert run(data) == ([], [f"Citation {data['segment_id']} {suffix}"])
    assert run({"segment_id": sid, "start_ms": 15_000, "end_ms": 12_000, "quote": "Pressure"}) == (
        [],
        [f"Citation {sid} timestamps are inconsistent."],
    )
    for broken in (
        {"start_ms": 10_000, "end_ms": 15_000, "quote": "Pressure"},
        {"segment_id": sid, "end_ms": 15_000, "quote": "Pressure"},
        {"segment_id": sid, "start_ms": "soon", "end_ms": 15_000, "quote": "Pressure"},
        {"segment_id": sid, "start_ms": 10_000, "end_ms": 15_000},
    ):
        assert run(broken) == ([], ["Citation has an invalid shape."])

    instance = TranscriptCitation(
        segment_id=segment.segment_id, start_ms=10_000, end_ms=20_000, quote="narrow pipe."
    )
    accepted_models, errors = validator.validate_and_canonicalize(
        citations=[instance], context=context
    )
    assert (accepted_models, errors) == ([instance], [])


def test_dict_without_kind_is_a_transcript_citation() -> None:
    context, segment, _ = _mixed_context()
    accepted, errors = DeterministicCitationValidator().validate_and_canonicalize(
        citations=[
            {
                "segment_id": str(segment.segment_id),
                "start_ms": 10_000,
                "end_ms": 15_000,
                "quote": "Pressure falls",
            }
        ],
        context=context,
    )
    assert errors == []
    assert len(accepted) == 1
    assert isinstance(accepted[0], TranscriptCitation)
    assert accepted[0].model_dump(mode="json")["kind"] == "transcript"


def test_mixed_list_returns_both_kinds_in_order() -> None:
    context, segment, document = _mixed_context()
    accepted, errors = DeterministicCitationValidator().validate_and_canonicalize(
        citations=[
            {
                "kind": "document",
                "segment_id": str(document.segment_id),
                "material_id": str(document.material_id),
                "page": 4,
                "quote": "holds along a streamline",
            },
            {
                "segment_id": str(segment.segment_id),
                "start_ms": 10_000,
                "end_ms": 15_000,
                "quote": "Pressure falls",
            },
            {
                "kind": "document",
                "segment_id": str(document.segment_id),
                "page": 5,
                "quote": "inviscid flow",
            },
            {"kind": "document", "segment_id": str(document.segment_id), "quote": "inviscid flow"},
        ],
        context=context,
    )
    assert errors == [f"Citation {document.segment_id} page does not match the fragment."]
    assert [type(item) for item in accepted] == [
        DocumentCitation,
        TranscriptCitation,
        DocumentCitation,
    ]
    first, _, last = accepted
    assert isinstance(first, DocumentCitation) and isinstance(last, DocumentCitation)
    assert (first.material_id, first.page) == (document.material_id, 4)
    assert (last.material_id, last.page, last.quote) == (document.material_id, 4, "inviscid flow")
