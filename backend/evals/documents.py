"""Retrieval benchmark over PDF-style `DocumentFragment`s.

Ranking goes through the production `BM25Index` and `rank_hybrid`, so the numbers
describe the code that serves students. Dense and hybrid need an embedding provider.
"""

from __future__ import annotations

import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from app.axiom.interfaces import EmbeddingProvider
from app.axiom.lexical import BM25Index, rank_hybrid
from app.axiom.models import DocumentFragment
from app.config import get_settings

from evals.scoring import mean, recall_at_k, reciprocal_rank

CASES_PATH = Path(__file__).resolve().parent / "cases/documents.json"
TOP_K = 4
METHODS = ("lexical", "dense", "hybrid")


def _fragments(items: list[dict[str, object]]) -> list[DocumentFragment]:
    lecture_id = uuid5(NAMESPACE_URL, "darisai/eval/documents/lecture")
    material_id = uuid5(NAMESPACE_URL, "darisai/eval/documents/material")
    return [
        DocumentFragment(
            segment_id=uuid5(NAMESPACE_URL, f"darisai/eval/documents/{index}"),
            lecture_id=lecture_id,
            material_id=material_id,
            page=int(str(item["page"])),
            ordinal=index,
            text=str(item["text"]),
        )
        for index, item in enumerate(items)
    ]


def _summary(rows: list[dict[str, list[int]]], relevant: list[list[int]], method: str) -> object:
    ranked = [row[method] for row in rows]
    return {
        "recall@4": round(
            mean([recall_at_k(r, gold, TOP_K) for r, gold in zip(ranked, relevant, strict=True)]),
            4,
        ),
        "mrr": round(
            mean([reciprocal_rank(r, gold) for r, gold in zip(ranked, relevant, strict=True)]),
            4,
        ),
    }


async def run_documents(provider: EmbeddingProvider | None) -> dict[str, object]:
    settings = get_settings()
    corpus = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    fragments = _fragments(corpus["fragments"])
    texts = [fragment.text for fragment in fragments]
    index = BM25Index(texts)
    passages = await provider.embed_passages(texts) if provider is not None else []
    rankings: dict[str, list[dict[str, list[int]]]] = {"exact": [], "paraphrase": []}
    relevant: dict[str, list[list[int]]] = {"exact": [], "paraphrase": []}
    for case in corpus["cases"]:
        query = str(case["query"])
        ranked = {"lexical": [c.index for c in index.search(query, TOP_K)]}
        if provider is not None:
            vector = await provider.embed_query(query)
            scores = [
                sum(a * b for a, b in zip(vector, passage, strict=True)) for passage in passages
            ]
            ranked["dense"] = sorted(range(len(scores)), key=lambda i: (-scores[i], i))[:TOP_K]
            ranked["hybrid"] = rank_hybrid(
                segments=fragments,
                dense_scores=scores,
                query=query,
                focus_ms=0,
                before_ms=settings.axiom_before_ms,
                after_ms=settings.axiom_after_ms,
                top_k=TOP_K,
                dense_candidates=settings.axiom_dense_candidates,
                lexical_candidates=settings.axiom_lexical_candidates,
                rrf_k=settings.axiom_rrf_k,
                dense_weight=settings.axiom_dense_weight,
                lexical_weight=settings.axiom_lexical_weight,
                temporal_weight=0.0,
                dense_floor=-1.0,
                use_temporal=False,
                use_expansion=True,
            )
        rankings[str(case["type"])].append(ranked)
        relevant[str(case["type"])].append([int(i) for i in case["relevant"]])
    report: dict[str, object] = {"fragments": len(fragments)}
    for kind, rows in rankings.items():
        entry: dict[str, object] = {"cases": len(rows)}
        for method in METHODS:
            ready = method == "lexical" or provider is not None
            entry[method] = _summary(rows, relevant[kind], method) if ready else None
        report[kind] = entry
    return report
