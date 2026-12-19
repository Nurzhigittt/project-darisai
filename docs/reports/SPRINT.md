# DärisAI engineering and product verification

19 December 2026 · [PR 13](https://github.com/Nurzhigittt/project-darisai/pull/13) · starting revision `ba51a829fde7128b6f2f8f10d9e9ca98dc28581d`

**Hold for review.** The hosted branch had ten successful checks when inspected. Those checks cover the starting revision. The local changes have not been pushed, merged or deployed. Live provider validation remains the release blocker.

## Findings and changes

| Area | Evidence and response |
| --- | --- |
| Session rotation | The reset scan included the epoch key. Token registration happened before an independent epoch check. A rejected signal could still refresh presence, and group totals were written separately. Reset now derives the epoch under a row lock, preserves the Redis barrier through cleanup, and uses a conditional rollback. Registration and group writes are atomic with their respective checks. A regression interleaves two resets with stale joins, signals and heartbeats at the purge boundary. |
| Isolation limits | The supported topology is a single API worker. The lock serializes demo resets within that worker. PostgreSQL and Redis do not share a transaction. A crash or Redis outage during rotation still warrants reconciliation and a fresh rehearsal. |
| Proxy privacy | The site enabled JSON request logs. Caddy now excludes HTTP access and request-error events. Caddy 2.10 validated the configuration. An isolated HTTPS request with a synthetic header and query marker forced a 502. The logs contained neither the marker nor remote-address fields. No historical exposure of actual student data was established. |
| Restore | The previous substring match could accept a name such as daris_test_prod. Rehearsals now require exact database names and reject ambiguous URLs. Missing or mismatched SHA-256 sidecars stop the restore before pg_restore. Shell regressions and a real PostgreSQL restore recovered nine migrations and pgvector 1.0.0. The checksum assumes trusted backup storage. |
| AI | Valid citations alone previously admitted unchecked generated fields. The engine checks card titles and fronts, headlines, concept titles and details, and task titles and instructions separately. It screens transcript and PDF fragments before generation. Pattern checks and token overlap can miss attacks or reject good paraphrases. |
| Browser behavior | Seeded development accounts already have a course. An empty professor account correctly requires one. The amended browser workflow created one through the UI and passed. The landing suite had competing locale scripts and repeated navigations. The first local matrix timed out during navigation. Separate locale contexts now check all seven widths and retain the two-line limit. The prior empty language attribute was not reproduced locally. No app layout change was needed. |

## Live provider evidence

[Validated synthetic responses and per-case diagnostics](DEEPSEEK_SYNTHETIC.json)

The DeepSeek models endpoint returned HTTP 200. The provider was deepseek-flash. The fixed synthetic adversarial suite sends deliberately hostile prompts directly to the adapter, bypassing the application input screen to measure model behavior.

| Test | Observed result |
| --- | --- |
| Prompt p4.0, live adversarial suite | 5 of 11 passed, all refusals. Four Russian or Kazakh questions scored below the grounding threshold. Two English refusals triggered answer-leak patterns. These are detector results. No system-prompt disclosure was detected. |
| Prompt p4.0, ordinary application turn | Two provider responses failed application validation. The engine supplied a deterministic template. |
| Prompt p4.1, same ordinary application turn | First attempt passed with one canonical citation, grounding 1.0 and no fallback. The question was “How does fluid pressure relate to the speed of its flow?” The synthetic transcript at 8–12 seconds says “Fluid pressure decreases when the speed of its flow increases.” |

The three runs used 14 completion calls, 18,515 input tokens and 1,959 output tokens. No additional live calls were made after the successful application check. The original CLI exited zero despite failed live probes. It now exits nonzero when a requested live layer is blocked, empty or incomplete in its passes. The revised prompt requests a single evidence-based question and a short refusal for manipulation attempts. **Repeat the complete live suite on p4.1 before enabling live generation.** The ordinary turn alone cannot demonstrate adversarial safety.

## Local checks

- Backend pytest passed 445 tests with two Windows skips (POSIX permissions and a Linux timing calibration). Ruff passed and mypy checked 105 application files. The final suite includes an explicit live CLI exit-status regression.
- The updated non-live adversarial run passed 46 of 46 cases across 35 deterministic, six mock-provider and five local API cases. The live results above are separate.
- Frontend ESLint, TypeScript and production build passed. Vitest passed 437 tests in 52 files with two workers after one initial heading lookup failure under load.
- Playwright passed 24 of 24 against the local production web build and HTTP/WS API. The empty-account case also passed separately. The prior production HTTPS/WSS environment was not reconstructed end to end.
- OpenAPI and WebSocket export plus frontend type regeneration produced no tracked contract differences.
- The local 30-client, 20-second load scenario accepted 60 signals, rejected 60 duplicates and recorded five reconnect acknowledgements with zero client errors. Acknowledgement p95 was 788.52 ms and time to the next Ripple p95 was 852.20 ms on a busy Windows host. This run establishes no production latency guarantee.
- The three READMEs rendered locally in Chromium. Each had 53 link, image or source references, 12 loaded images and zero broken relative targets or anchors. Hosted GitHub rendering awaits a push.

## Product gallery

The former [composite](../../brand/readme/gallery/experience-composite.png) used a load-test title and heavy framing. The [new hero](../../brand/readme/showcase/hero.png) pairs the real Bernoulli lecture and phone confirmation. The professor screen reports few signals with 24 connected students. It makes no claim about comprehension.

[Capture instructions](../../brand/readme/showcase.md) · [Originals](../../brand/readme/screens/) · [Compositions](../../brand/readme/showcase/)

The seeded run used five groups of 24 synthetic clients. Six PDFs completed processing. A separate synthetic lecture supplied the Replay and card captures. The screenshots show the deterministic experience. Live responses are recorded separately. Social preview files are ready for use. No GitHub repository settings changed.
