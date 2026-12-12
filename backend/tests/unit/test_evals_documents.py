from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import pytest
from app.axiom.embeddings import FakeEmbeddingProvider
from app.axiom.lexical import stem_key, tokenize
from evals import runner
from evals.documents import CASES_PATH, run_documents


def _corpus() -> dict[str, Any]:
    return json.loads(CASES_PATH.read_text(encoding="utf-8"))  # type: ignore[no-any-return]


async def test_every_exact_case_finds_its_gold_fragment_in_the_lexical_top_4() -> None:
    report = await run_documents(None)
    exact = report["exact"]
    assert isinstance(exact, dict)
    assert exact["lexical"]["recall@4"] == 1.0
    assert exact["cases"] >= 8


async def test_paraphrase_cases_are_reported_not_asserted() -> None:
    report = await run_documents(None)
    paraphrase = report["paraphrase"]
    assert isinstance(paraphrase, dict)
    assert 0.0 <= paraphrase["lexical"]["recall@4"] <= 1.0
    assert 0.0 <= paraphrase["lexical"]["mrr"] <= 1.0
    assert paraphrase["dense"] is None
    assert paraphrase["hybrid"] is None


def test_documents_corpus_is_consistent() -> None:
    corpus = _corpus()
    fragments = corpus["fragments"]
    cases = corpus["cases"]
    ids = [case["id"] for case in cases]
    assert len(ids) == len(set(ids))
    assert {fragment["language"] for fragment in fragments} == {"ru", "kk", "en"}
    assert {case["language"] for case in cases} == {"ru", "kk", "en"}
    counts = Counter(case["type"] for case in cases)
    assert counts["exact"] >= 8
    assert counts["paraphrase"] >= 8
    for case in cases:
        assert case["relevant"]
        assert all(0 <= index < len(fragments) for index in case["relevant"])
        assert case["split"] in {"tune", "holdout"}
        gold = {
            stem_key(token)
            for index in case["relevant"]
            for token in tokenize(fragments[index]["text"])
        }
        shared = gold & {stem_key(token) for token in tokenize(case["query"])}
        if case["type"] == "exact":
            assert shared, case["id"]
        else:
            assert not shared, (case["id"], shared)


async def test_lexical_only_run_never_builds_the_onnx_provider(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def refuse(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("the ONNX provider must not be built")

    monkeypatch.setattr(runner.OnnxE5EmbeddingProvider, "__init__", refuse)
    target = tmp_path / "report.json"
    monkeypatch.setattr(sys, "argv", ["runner", "--lexical-only", "--output", str(target)])
    await runner.main()
    report = json.loads(target.read_text(encoding="utf-8"))
    assert "retrieval" not in report
    assert report["documents"]["exact"]["lexical"]["recall@4"] == 1.0
    assert report["documents"]["exact"]["dense"] is None


async def test_full_run_builds_one_embedding_provider_for_both_benchmarks(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    built: list[FakeEmbeddingProvider] = []

    def build(_settings: object) -> FakeEmbeddingProvider:
        built.append(FakeEmbeddingProvider())
        return built[-1]

    monkeypatch.setattr(runner, "OnnxE5EmbeddingProvider", build)
    target = tmp_path / "report.json"
    monkeypatch.setattr(sys, "argv", ["runner", "--output", str(target)])
    await runner.main()
    assert len(built) == 1
    report = json.loads(target.read_text(encoding="utf-8"))
    assert report["documents"]["exact"]["dense"] is not None
    assert "retrieval" in report
