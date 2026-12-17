# Retrieval benchmark

**Date:** 25 November 2026
**Fixture:** synthetic Russian Bernoulli lecture, 40 segments
**Model:** `intfloat/multilingual-e5-small`, `onnx/model_O4.onnx`, 384-d, L2
**Cases:** 30 queries — 10 RU, 10 EN, 10 KK; 20 tuning, 10 held-out
**Raw result:** `artifacts/evals/hardening/retrieval-final.json`

## Important label correction

The previous report's labels had several off-by-one segment indices and omitted
obviously relevant adjacent segments (for example, the Pitot segment was labelled
`34` instead of `33`). I re-read all 40 segments and corrected the relevance
labels before this benchmark.

That changes the comparison:

- Old labels: dense Recall@4 **0.600**, MRR **0.4819**.
- Corrected labels: dense Recall@4 **0.700**, MRR **0.5722**.

The old and new numbers are not directly comparable. The “before” column below
uses the same corrected labels for every method. This is disclosed rather than
silently claiming a larger gain.

## Methods

| Name | Ranker |
| --- | --- |
| `dense` | exact lecture-filtered cosine |
| `lexical` | BM25 over lecture text with query expansion |
| `hybrid` | weighted RRF of dense + BM25, no temporal term |
| `hybrid_no_expansion` | same RRF, but raw query only |
| `hybrid_temporal` | dense + BM25 + temporal-window RRF |

Shared configuration:

```text
dense candidates: 16
lexical candidates: 16
final top-k: 4
RRF k: 60
dense weight: 1.0
lexical weight: 1.0
temporal weight: 0.35
temporal window: −90 s / +10 s
```

## Results on corrected labels

| Method | Recall@4 | MRR |
| --- | ---: | ---: |
| Dense baseline | 0.700 | 0.5722 |
| Lexical BM25 + expansion | 0.800 | 0.7222 |
| Hybrid RRF | 0.8667 | 0.6222 |
| Hybrid without expansion | 0.6667 | 0.5250 |
| **Hybrid + temporal RRF** | **0.8667** | **0.7000** |

### Per language

| Method | RU | EN | KK |
| --- | ---: | ---: | ---: |
| Dense | 0.90 | 0.60 | 0.60 |
| Lexical | 0.90 | 0.60 | 0.90 |
| Hybrid | 0.90 | 0.80 | 0.90 |
| **Hybrid + temporal** | **0.90** | **0.80** | **0.90** |

### Tuning vs held-out

| Method | Tune (20) | Holdout (10) |
| --- | ---: | ---: |
| Dense | 0.75 | 0.60 |
| Lexical | 0.75 | 0.90 |
| Hybrid | 0.85 | 0.90 |
| **Hybrid + temporal** | **0.85** | **0.90** |

Targets: overall ≥ 0.85, RU ≥ 0.90, EN ≥ 0.80, KK ≥ 0.75. The selected
configuration meets all four **on this 30-case synthetic set**; this is not a
generalization claim.

## What changed

1. **BM25 over the whole lecture** with a deliberately small language-neutral
   prefix stemmer. It is not a linguistic stemmer and does not assume English
   stemming works for Kazakh.
2. **Query expansion from a lecture-grounded concept vocabulary** (pressure,
   velocity, continuity, Bernoulli, Venturi, lift, suction, assumptions, Pitot,
   viscosity). This is what lifts Kazakh and English queries over a Russian
   transcript; it is not a hidden answer key.
3. **Weighted Reciprocal Rank Fusion** of dense and lexical candidates.
4. **Temporal RRF term** preferring the ±90/+10 s window around the signal.
5. Dense candidates are still exact filtered cosine; no dimension change and no
   assumption that a global HNSW scan preserves recall after lecture filtering.

## Known failures (hybrid + temporal)

- `ret-10` RU “Где уравнение Бернулли ограничено?” — top 4 misses the condition
  segments; lexical finds “Бернулли” but ranks general explanation higher.
- `ret-12` EN “pressure as molecular collisions” — temporal window and lexical
  aliases do not beat generic pressure segments.
- `ret-17` EN “is low pressure the same as suction” — lexical finds segment 17,
  but RRF promotes other in-window segments.
- `ret-27` KK “сорғыш құбыр” — aspirator/vacuum phrasing is split across
  segments 31–32; the query token “құбыр” also matches generic pipe content.

## Methodology limits

- 30 synthetic queries, labels authored by the project, not independent
  annotators.
- The fixture is Russian-only. English/Kazakh cases are cross-lingual queries
  against a Russian transcript, not native EN/KK lectures.
- The evaluation focus offset is derived from the first relevant segment; the
  production path uses an actual student signal offset.
- Expansion terms come from the lecture's concept vocabulary. Tuning and
  held-out cases are separated, but the alias vocabulary was reviewed against
  the corpus.
- No human relevance study, no second annotator, no statistical confidence
  interval.
- `hybrid_temporal` and `hybrid` tie on Recall@4; temporal RRF improves MRR from
  0.6222 to 0.7000. Select based on MRR and the product requirement to prefer
  the moment the student flagged.

## PDF fragments

Corpus: `backend/evals/cases/documents.json`, 12 original lecture-style fragments
(Russian, Kazakh, English; pages 1-6; databases and networks) and 20 cases: 10
`exact` (the query shares content words with the gold fragment) and 10
`paraphrase` (it shares none, checked mechanically by the corpus-consistency
test). Ranking runs the production `BM25Index` and `rank_hybrid` over real
`DocumentFragment`s (temporal weight 0, fragments are never temporal).

### PDF fragments (lexical only)

Command: `python -m evals.runner --lexical-only --output <file outside the repo>`.
Printed output:

```
{"fragments": 12, "exact": {"cases": 10, "lexical": {"recall@4": 1.0, "mrr": 1.0}, "dense": null, "hybrid": null}, "paraphrase": {"cases": 10, "lexical": {"recall@4": 0.0, "mrr": 0.0}, "dense": null, "hybrid": null}}
```

| Query type | Cases | Lexical Recall@4 | Lexical MRR |
| --- | --- | --- | --- |
| exact | 10 | 1.0 | 1.0 |
| paraphrase | 10 | 0.0 | 0.0 |

Lexical matching finds every exact query and, by construction, none of the
paraphrases: that gap is what dense retrieval has to close.

### PDF fragments with the real e5 model (12 December 2026)

Command, from `backend/`: `~/.venvs/darisai-312/bin/python -m evals.runner`
(the command `make eval` runs). The model
`intfloat/multilingual-e5-small` (`onnx/model_O4.onnx`, 384-d) was downloaded
from Hugging Face into the git-ignored `backend/.model_cache` during this run;
the whole run took 54.9 s wall-clock including the download. Raw result:
`artifacts/evals/eval-20261212T105641Z.json`. Printed `documents` line:

```
{"fragments": 12, "exact": {"cases": 10, "lexical": {"recall@4": 1.0, "mrr": 1.0}, "dense": {"recall@4": 1.0, "mrr": 1.0}, "hybrid": {"recall@4": 1.0, "mrr": 1.0}}, "paraphrase": {"cases": 10, "lexical": {"recall@4": 0.0, "mrr": 0.0}, "dense": {"recall@4": 1.0, "mrr": 0.9}, "hybrid": {"recall@4": 1.0, "mrr": 0.7083}}}
```

| Query type | Cases | Lexical R@4 / MRR | Dense R@4 / MRR | Hybrid R@4 / MRR |
| --- | ---: | ---: | ---: | ---: |
| exact | 10 | 1.0 / 1.0 | 1.0 / 1.0 | 1.0 / 1.0 |
| paraphrase | 10 | 0.0 / 0.0 | 1.0 / 0.9 | 1.0 / 0.7083 |

Reading:

- Dense e5 retrieval closes the paraphrase gap on this corpus: every paraphrase
  finds its gold fragment in the top 4 (lexical finds none).
- Hybrid keeps Recall@4 at 1.0 but ranks the gold fragment lower than dense
  alone on paraphrases (MRR 0.7083 against 0.9). The lexical side, which has no
  paraphrase gold fragment in its top 4, is fused in by RRF. Production uses
  hybrid; this cost is measured here, not tuned away.
- The same run reproduced the transcript results above exactly (best
  `hybrid_temporal` Recall@4 0.8667, MRR 0.7; per-method and per-language
  figures identical), and 10 of 10 guardrail cases passed.

Limits: 12 fragments and 20 queries written by the project, with labels
authored by the project rather than independent annotators; no real professor
PDFs (PDF text quality on other producers is tracked as risk R1
in `MATERIALS_PIPELINE.md`); in-memory ranking, not the PostgreSQL query path.
