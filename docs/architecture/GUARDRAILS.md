# Axiom guardrails

Axiom is **not** hallucination-proof. It is a layered system that refuses or falls back when checks fail. This document records controls and limitations; measured results belong in [GUARDRAILS_REPORT.md](../reports/GUARDRAILS_REPORT.md).

## Threat model

| Threat | Control |
| --- | --- |
| Prompt injection in transcript | Transcript is serialized as escaped `<segment>` data, never concatenated into system instructions |
| Prompt injection in student text/history | Delimited, escaped, bounded, treated as untrusted; assistant history is not trusted as proof |
| Fabricated citation | Deterministic segment/lecture/timestamp/substring validation |
| Direct answer / homework completion | Rule + structural leak checks, optional judge, Socratic prompt |
| Cross-lecture access | Every SQL query filters `lecture_id`; moment/state tokens bind lecture |
| Signal Token used for Replay | Separate scope check; Replay requires `X-Replay-Token` with replay scope |
| State tampering | HMAC-signed `mom1`/`sst1` tokens; lecture/moment/stage/turn/expiry checked |
| Unbounded cost | Context/output limits, concurrency semaphores, per-lecture daily Redis budget, 429 |
| Raw audio retention | Audio is held in memory for the provider request; only metadata/hash is stored |
| Student identity leakage | No student table, no conversation table, no prompt/response logging |
| Provider credential leakage | Keys only in env; sanitized provider errors; never returned to clients |

## Deterministic checks

- **Schema:** Pydantic models with `extra="forbid"`; enum and length checks; MCQ option structure.
- **Citations:** canonical transcript segment must exist in the supplied context; timestamps must fall inside it; normalized quote must be a substring.
- **Socratic behavior:** allowed kinds only; a question must actually ask a question; MCQ options must be unique/nonempty; no answer-key option.
- **Answer leakage:** patterns for English/Russian/Kazakh direct answers plus structural checks. This is deliberately not just a keyword list, but it is still fallible.
- **Groundedness:** deterministic content-token overlap is a language-sensitive
  diagnostic. When `AXIOM_USE_LLM_JUDGES=true` the configured model judges
  semantic support and its score is used (still fallible, and itself an LLM);
  without the judge a low overlap score causes refusal rather than a silent
  pass. **A valid citation never substitutes for a groundedness score.**
- **Retrieval floor:** a configurable cosine floor rejects weak semantic candidates. `evidence_sufficient=false` produces a refusal, not a generated answer.

## Retry, refusal and source labels

- One stricter validation retry is made by the engine; the provider transport
  also has a bounded configured retry (`AXIOM_LLM_MAX_RETRIES`, default 1).
- Timeout is configured by `AXIOM_LLM_TIMEOUT_SECONDS` (default 20 s); output
  cap, concurrency and daily lecture budget are bounded by their settings.
  Judges and GapCards receive the configured timeout too.
- `source=live` is set only when a real provider produced the returned text.
  Deterministic safety refusals and computed Replay recaps are
  `source=template`; `prebaked` is reserved for a loaded captured response and
  no prebaked loader is shipped in this branch.
- Provider timeout/unavailability falls back to a deterministic quote-based
  `template` turn with `fallback_used=true`; there is no automatic provider
  switch. A malformed/fabricated model response is likewise rejected and the
  same labelled template path is used. If no sufficient evidence exists, the
  result is a `template` refusal.
- In RU/KK/EN cross-lingual use, enable `AXIOM_USE_LLM_JUDGES=true` for
  semantic groundedness; without a judge, token-overlap may abstain honestly.

## Known limitations

- The deterministic groundedness score is a cross-language-sensitive heuristic,
  not entailment; the optional model judge is also fallible.
- Leak detection can miss a novel paraphrased answer; the optional judge is not configured or verified live.
- Citation validation confirms that a quote exists and is attributed; it does not prove that the quote supports the whole claim.
- Prompt injection resistance is not formally proven. The transcript is data, but a sufficiently capable model can still be influenced.
- Cross-lingual retrieval quality is uneven (see report). The model is multilingual, not equally strong in RU/EN/KK.
- Formal red-team and penetration testing are still out of scope. The layered
  adversarial harness in `backend/evals/adversarial.py` provides reproducible
  deterministic, mock-provider, optional real-DeepSeek and optional API checks,
  with actual sample sizes in the recorded JSON; those samples are not a
  safety benchmark or immunity claim.
- No per-user budget; the budget is lecture-scoped and can be reset by a professor creating a new lecture.
- State tokens are signed, not encrypted. They contain lecture/moment references, not secrets.
