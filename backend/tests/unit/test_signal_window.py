from __future__ import annotations

import uuid

from app.axiom.intelligence import attach_signal_window
from app.axiom.models import TranscriptCitation
from app.schemas.insights import InsightConcept
from app.schemas.lectures import ClusterOut


def _concept(start_ms: int, end_ms: int) -> InsightConcept:
    return InsightConcept(
        title="Pressure and flow speed",
        detail="Detail",
        citations=[
            TranscriptCitation(
                segment_id=uuid.uuid4(), start_ms=start_ms, end_ms=end_ms, quote="Quote"
            )
        ],
        window_start_ms=start_ms,
        window_end_ms=end_ms,
    )


def _cluster(start_ms: int, end_ms: int | None, unique: int) -> ClusterOut:
    return ClusterOut(
        cluster_id=uuid.uuid4(),
        start_ms=start_ms,
        end_ms=end_ms,
        peak_intensity=0.8,
        unique_tokens=unique,
    )


def test_concept_takes_the_window_of_the_cluster_its_evidence_belongs_to() -> None:
    clusters = [_cluster(34_000, 59_000, 7), _cluster(104_000, 125_000, 5)]
    bound = attach_signal_window(_concept(0, 9_000), clusters, before_ms=90_000, after_ms=10_000)
    assert (bound.window_start_ms, bound.window_end_ms, bound.unique_signals) == (34_000, 59_000, 7)

    later = attach_signal_window(
        _concept(95_000, 104_000), clusters, before_ms=90_000, after_ms=10_000
    )
    assert (later.window_start_ms, later.window_end_ms) == (104_000, 125_000)


def test_unrelated_evidence_clears_the_window_instead_of_claiming_one() -> None:
    bound = attach_signal_window(
        _concept(600_000, 609_000), [_cluster(34_000, 59_000, 7)], before_ms=90_000, after_ms=10_000
    )
    assert bound.window_start_ms is None
    assert bound.window_end_ms is None
    assert bound.unique_signals is None
