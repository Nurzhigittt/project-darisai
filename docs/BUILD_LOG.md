# Build log

Timezone: Asia/Qyzylorda (UTC+05:00). Date: 25 November 2026.
This log records what was actually run. It does not reconstruct work that did not happen.

## Starting state

- Original implementation repository: `https://github.com/hackathon-worldAI-2026-ULTRA/daris-ai`
- Original base commit: `fd9e564b734d41c6e5b05a41c270c0e8fe353f16` (`Create README.md`)
- Original content: a 7-byte `README.md` with the text `ignore`.
- Original branch: `feat/phase-0-1-foundation-realtime`.
- New canonical repository: `https://github.com/Nurzhigittt/project-darisai`
- New repository initial commit: `b3b9546d01e0ac0f79c468161590c95f599dc1cd` (`Initial commit`, 17-byte README).
- The old and new histories were joined with **merge commit `ebee09c`**, so neither the original history nor the new repository's initial commit was rewritten.
- No force-push, history rewrite or fabricated authorship was used.

## Milestones and verification

### 1. Specification and environment

- Extracted and read all 36 PDF pages.
- Confirmed the local availability of Node 24, pnpm 12.4.1, Python 3.14.4, PostgreSQL 18.6 and a portable Redis 5.0.14.1.
- Docker and GitHub CLI were not installed.
- Built pgvector 0.8.1 for PostgreSQL 18 with Visual Studio Build Tools and installed it into a project-local extension path (`C:\daris-runtime`, not part of the repository).
- Initialized an isolated PostgreSQL cluster on `127.0.0.1:55432` with trust auth for local development.
- Verified `CREATE EXTENSION vector` and version `0.8.1`.

### 2. Backend foundation

- FastAPI lifecycle, typed settings, asyncpg pool, Redis client, request IDs, structured privacy-aware logs, CORS, readiness, Prometheus metrics and `/api/v1/status`.
- Raw SQL migration runner with advisory lock and checksum verification.
- Applied migration `001_initial_schema` successfully to the local database and the test database.
- Verified `/health`, `/ready`, `/api/v1/status` and `/api/v1/privacy/manifest` return real responses.
- Verified professor login, lecture creation, student join, start, signal acknowledgement, duplicate rejection and cooldown against the running API.

### 3. Realtime and analytics

- Implemented the WebSocket envelope, hello timeout, role/lecture authorization, heartbeat and close codes.
- Implemented atomic Redis Lua signal processing: idempotency then cooldown, then sliding window/buckets.
- Implemented the pure Ripple engine with tests for small groups, sustained clusters, recovery, hysteresis, consecutive clusters and deterministic EWMA.
- Implemented cluster persistence, minute/bucket flushing and factual summary endpoints.
- Fixed two implementation issues discovered by tests:
  - a zero-valued cluster start offset was treated as falsy;
  - a `name`-column privacy test would have rejected legitimate `professors.name`; replaced with an explicit allowlist.

### 4. Frontend

- Next.js App Router, TypeScript strict, Tailwind design system and EN/RU/KK dictionaries.
- Landing, join, student Signal, professor login/home/live, QR presentation, summary, privacy, status, offline and error screens.
- IndexedDB confirmed history, client sequence allocation, bounded offline queue, WebSocket reconnect with jitter and heartbeat.
- PWA manifest, icons, service worker app-shell cache and offline route.
- Fixed Tailwind CSS-variable opacity classes that silently omitted backgrounds; introduced RGB channel variables and named alpha colors.
- Fixed SignalButton pointer instability caused by a continuous scale animation.
- Fixed one WCAG contrast failure: muted text changed from `#706D79` to `#686570`.

### 5. Verification commands and actual results

All commands below were executed locally. The final passing run is the run recorded in the handover.

```text
backend:  ruff check app tests
          All checks passed!
backend:  mypy app
          Success: no issues found in 49 source files
backend:  pytest -q
          37 passed, 1 warning in 12.19s
frontend: pnpm lint
          passed
frontend: pnpm typecheck
          passed
frontend: pnpm test
          11 passed (4 files)
frontend: pnpm build
          compiled successfully; 13 routes emitted
e2e:      pnpm e2e
          7 passed (37.4s)
          (4 axe WCAG 2.2 AA scans + full workflow + invalid code + localization)
secrets:  gitleaks 8.24.3 --no-git
          no leaks found
```

One earlier Playwright run timed out at the end-of-lecture dialog. The dialog trigger/confirm got deterministic test IDs, the test was rerun alone (passed, 11.9 s), and the full suite then passed 7/7. This is recorded as a residual flake risk in the handover.

### 6. Load test

Final raw reports:

- `artifacts/loadtest/loadtest-20261125T104041Z.json` — 300 synthetic students, one lecture.
- `artifacts/loadtest/loadtest-20261125T103811Z.json` — 60 synthetic students, three lectures.

300-client result:

```text
connected: 300/300
accepted signals: 400
duplicate acknowledgements: 400
reconnect probes: 5/5 duplicate after reconnect
ack p50/p95/p99: 4.45 / 11.37 / 17.38 ms
signal-to-Ripple p50/p95/p99: 263.44 / 493.25 / 519.84 ms
errors: 0
```

60-student/3-lecture result:

```text
connected: 60/60
accepted signals: 60
duplicate acknowledgements: 60
ack p95: 13.16 ms
signal-to-Ripple p95: 487.41 ms
errors: 0
```

The 300-client p95 is below the 500 ms target by 6.75 ms. This is a narrow margin; p99 is above target. See `docs/PERFORMANCE_REPORT.md` for limits.

### 6.5 Visual refresh for the new repository

- Replaced the app icon with an original open-ripple mark and regenerated PWA 192/512/maskable/apple icons.
- Built a new iMac-style hero composition with an original warm cream → peach → sage gradient, aluminium all-in-one monitor, dock glyphs and a real production-build professor screenshot. No third-party brand logo was used.
- Captured a fresh real-data product run: 8 synthetic students connected through the actual WebSocket gateway, 8 accepted signals, a persisted cluster, then the professor summary. The final captures include 9 accepted signals, 9 unique participants and 1 cluster.
- Updated the browser logo to the new mark and improved the one-minute summary chart with a centred bar, grid and value label.
- Added a 1280×640 social preview and wired it into Next.js Open Graph/Twitter metadata.
- Final checks after the refresh: ESLint, TypeScript and production build passed; Playwright **7/7** passed; frontend unit tests **11/11** passed.

### 7. Unverified

- `docker compose up --build` was not executed: Docker is not installed in this environment.
- GitHub Actions workflows were committed but could not be executed remotely.
- No cloud deployment.
- No Lighthouse run, real-device 4G test or full manual screen-reader pass.
- No formal penetration test.

## Commits

| Commit | Subject |
| --- | --- |
| `2a47b81d065e3c76da90ba71b23be498c2abfa9f` | `chore: initialize DärisAI monorepo foundation` |
| `a319cabda50e00e0c9c70a78af5595f07f66d3f2` | `feat(backend): implement Signal and Ripple pipeline` |
| `d3f0363660ed2b017ce5668f4feebb592340c86d` | `feat(frontend): build accessible Signal and Ripple experience` |
| `2f0e799b1548cdfdbaa7e0fa8eeed631db2d7086` | `test(ci): add contract checks, E2E, load testing and quality gates` |
| `5063876c2e8c5f15fdcf9c14c87163b481cf2426` | `docs: audit specification and record delivery evidence` |
| `ebee09c` | `merge: bring Phase 0 and Phase 1 into project-darisai` |
| `ef1e93dda2d385cdf50ba7e7f41f95c638f789a1` | `feat(brand): refresh README, icons and product visuals` |

The original implementation was pushed to the old target at `5063876...` and its historical PR is <https://github.com/hackathon-worldAI-2026-ULTRA/daris-ai/pull/1>. The project was then imported into the new repository without rewriting either history: the old project history and the new repository's initial commit `b3b9546` meet at merge `ebee09c`. The final new-repository HEAD is reported after the documentation commit in the execution report and can be verified with `git rev-parse HEAD` / `git ls-remote origin`.

## Reproduction notes

The repository is self-contained for Docker and CI. The local verification also used infrastructure outside the repository:

- PostgreSQL extension path at `C:\daris-runtime\pgvector` because Program Files was not writable.
- Redis binary from the local workspace.
- Virtual environments in `backend/.venv` and `frontend/node_modules` are ignored by Git.

A clean reviewer should follow `README.md` and use Docker Compose or their own PostgreSQL/Redis with `pgvector` enabled. The committed migrations, contracts, tests and lockfiles are the reproducible artifacts.


## Post-merge contract drift fix

The Phase 2 backend merge (`31929a6`, merged as `dc72db3`) added insight, handoff, autonomy and cohort routes, but the committed `docs/contracts/openapi.json` and generated `types.gen.ts` were not regenerated in that commit. GitHub Actions correctly failed the **API and WebSocket contract drift** job at the `git diff --exit-code` step.

Fix: ran `python scripts/export_schemas.py` and `pnpm contracts`, then verified `pnpm typecheck` and `pnpm lint`. This is an additive contract update; no existing Phase 1 shape was removed.

## P1 BriefNext / Handoff frontend — 2026-11-26

Implemented the professor review/manual-authoring flow and public fragment-token Handoff route against the existing P2 contracts at `0cce36e`. Added summary/home navigation, EN/RU/KK text, state/error handling, server-authoritative transitions and test-only contract coverage. Fixed stale publication links after refresh, native dialog cancellation and the skip link overwriting the Handoff fragment. No backend or generated schema changes.

Actual local verification:

| Check | Result |
| --- | --- |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Passed; final build TypeScript check also passed |
| `pnpm test` | 31/31 tests, 7/7 files |
| `pnpm build --webpack` | Passed; 10 static pages generated and both new routes included |
| Default `pnpm build` | Interrupted after remaining at Turbopack compilation without further output |
| New Playwright contract scenarios | 3 attempted; Chrome launch failed before test execution (`SIGABRT`/`EPERM`), no axe pass claimed |
| Manual browser | Handoff missing-token/network states, desktop and 390×844 light/dark; keyboard skip preserves fragment and focuses main; no mobile horizontal overflow |
| Real API / existing full E2E / backend checks | Not run: no running API, PostgreSQL/pgvector, Redis or provided P2 test backend |

This is a locally implemented frontend slice, not verified end-to-end delivery. See `docs/handover/P1.md` for the integration checklist and deferred scope. No push, PR or deployment was performed.

Implementation commit: `283fae3c99f6842f5e30e3cf83cca4a709ca16f3` — `feat(frontend): add BriefNext review and public Handoff`, on `feat/p1-frontend-experience`.

## User-supplied design tokens — 2026-11-26

Applied the supplied light/dark background, primary, foreground, secondary, accent and surface values exactly. Updated their paired RGB variables for Tailwind opacity utilities and derived hover, soft, muted, border and focus tones. Added a primary-foreground token so pink buttons use dark text in dark mode. Warning states use the existing semantic attention color. Updated browser/PWA colors, the app-shell cache version, presentation background and QR foreground.

Verification: `pnpm lint`, `pnpm typecheck`, all 31 frontend tests (7 files), and `pnpm build --webpack` passed. A one-off calculation checked the exact supplied values and every paired RGB value; sampled body, muted, primary-button and badge text/background combinations exceeded 4.5:1. Primary-button text contrast is 7.65:1 in light mode and 5.66:1 in dark mode. This is not a complete WCAG audit.

Inspected the login screen in the built-in browser at desktop and 390×844 in both themes, confirmed computed colors, and found no horizontal overflow. Saved light/dark screenshots as session deliverables. Existing full-backend/E2E limitations above remain unchanged; no push or deployment was performed.

## User-supplied application icon — 2026-11-26

Replaced the active header, browser and installed-app icon references with exports of the supplied PNG. The canonical `docs/assets/app-icon.png` is byte-identical to the user's original; 64/180/192/512-pixel exports preserve the image composition and background. Removed the old SVG favicon, added `src/app/icon.png`, and updated the exporter to derive future icons from the checked-in artwork. New asset filenames avoid the previous Next image-optimizer cache; service-worker cache version v5 refreshes the manifest and app-shell assets.

Verification: `pnpm lint`, `pnpm typecheck`, all 31 frontend tests (7 files), and `pnpm build --webpack` passed. The build includes `/icon.png`. Verified PNG dimensions, manifest targets, canonical-source hash equality and exporter Python syntax. The browser loaded the new header image and metadata links; inspected the mark in light/dark themes and saved a header screenshot as a session deliverable. No push or deployment was performed.

## User-selected typography — 2026-11-26

Replaced Manrope with locally bundled Fontsource packages: Source Serif 4 600 for headings and IBM Plex Sans 400 for body copy, with 500/600 for controls and navigation. Normalized the old 700/800 utility weights to 600, preserved monospace codes/timers, and loosened the landing hero's tracking and line height. Concept, lecture-card and student-history titles now use heading elements. Font imports include Latin, Cyrillic and Cyrillic-ext subsets with `font-display: swap`; no runtime Google Fonts requests are introduced. The lockfile changes only the font dependencies.

Verification: `pnpm lint`, `pnpm typecheck`, all 31 frontend tests (7 files), and `pnpm build --webpack` passed. Checked computed heading/body/button/navigation families and weights in the built-in browser. Visually inspected Russian/Kazakh login copy at 390×844 and the landing page at mobile and 1280×800 desktop widths, including English copy and both themes; observed no horizontal overflow. The browser check caught an unquoted numeric family name, corrected to `"Source Serif 4"` in Tailwind before the successful build. Saved light/dark landing screenshots as session deliverables. Real-backend/E2E limitations above are unchanged; no push or deployment was performed.

## P3 Axiom milestone (`feat/p3-axiom-engine`)

- Added `200_p3_axiom_transcript.sql` and applied it to the local PostgreSQL instance.
- Downloaded and ran `intfloat/multilingual-e5-small` ONNX (384-d); 40/40 demonstration segments embedded, L2-normalized, finite.
- Imported the synthetic 40-segment Russian Bernoulli fixture through the real API; run status `completed`, `embedded=40`.
- Exercised Replay start/turn, GapCards and BriefNext/Handoff against the local API. Template source was returned because no LLM/STT credentials were available.
- `pytest -q`: **108 passed**; Ruff and mypy clean.
- Frontend: ESLint, TypeScript, Vitest 11/11 and production build passed; contracts regenerated and stable.
- AI evaluation: 30 retrieval cases, Recall@4 **0.600**, MRR **0.4819**; 10/10 deterministic guardrails. Raw result `artifacts/evals/eval-20261125T180048Z.json`.
- The earlier baseline made no live LLM/Whisper call; the hardening pass later verified live DeepSeek and Groq calls. No deployment or Docker run was performed.
- PR #2 GitHub Actions at `e19ffef`: backend, frontend, contract drift, secret scanning and E2E all passed.

## P3 AI hardening (commit `a8eeac2`)

- Hybrid retrieval added: exact filtered cosine + BM25 + weighted RRF + temporal RRF; dense-only mode retained.
- Corrected off-by-one relevance labels in the 30-case suite before reporting the new benchmark.
- Retrieval: overall Recall@4 **0.8667**, MRR **0.7000**; RU 0.90, EN 0.80, KK 0.90; held-out Recall@4 **0.90**.
- Adversarial suite: **32/32** constructed cases (29 deterministic, 1 fake LLM, 2 template). Live adversarial sample size: **0**.
- Live provider smoke: **10/10 functional checks** with DeepSeek `deepseek-flash`; Groq `whisper-large-v3-turbo` returned a timestamped transcription. Live P2 API BriefNext returned `source=live` and `pending_approval`. Raw artifacts `artifacts/evals/hardening/live-provider-smoke.json`, `provider-smoke.json` and `live-api-insight.json`.
- Added per-Replay-Token request cap, single-use state nonce, model prewarm and status readiness.
- Verification: **114 backend tests passed**, Ruff/mypy clean; frontend lint/typecheck/build/tests still run in the PR.
- Cold Replay turn 3.87 s; warm p50/p95 26.0/106.9 ms; 30-client Signal-to-Ripple p95 491.84 ms under AI load; 0 errors.
- No Docker or cloud deployment was performed. Live provider functional checks passed, but no live adversarial safety benchmark was run.

## P1 remaining frontend workflows — 2026-11-26

Implemented Cohort Memory and server-authoritative Autonomy controls in `2f828d7`. After discovering that the team had delivered the actual P3 APIs/contracts on `feat/p3-axiom-engine`, merged P3 `c21446a` into the P1 branch as `6deb064`, preserving both histories. Resolved CORS by retaining P1's PUT and P3's X-Replay-Token header allowance; shared main was not changed. The P3 evidence above belongs to that team's earlier environment and is not a successful backend run on this Mac.

Added Transcript JSON/audio import, BriefNext/Handoff server generation and evidence rendering, Socratic Replay, GapCards with local review scheduling, and the local learning library. Added EN/RU/KK copy and navigation. Replay credentials are separate from professor/Signal credentials; signed moments and state capabilities remain in memory. IndexedDB migration preserves prior records and revision checks prevent stale Replay/card writes from restoring cleared history. Uncertain professor mutations reconcile with one read and never automatically repeat the write. Moved the CORS regression tests into `tests/unit` so CI's explicit unit selection runs them.

Local verification:

| Check | Actual result |
| --- | --- |
| Frontend ESLint / TypeScript | Passed |
| Frontend Vitest | 175/175 tests in 15 files, including the final late-Signal-ACK/local-history deletion regressions |
| `pnpm build --webpack` | Passed; all new routes included. Default Turbopack build is not claimed as passing locally |
| Backend Ruff after P3 integration | Passed |
| Backend before P3 integration | Ruff/mypy and four real CORS middleware tests passed. Full pytest stopped because PostgreSQL at 127.0.0.1:55432 was unavailable |
| Backend after P3 integration | Mypy and pytest collection blocked by missing numpy. Exact dependency installation could not resolve `filelock==4.3.1` / `numpy==2.5.5` in this environment. No substitute dependencies installed |
| Contract regeneration after integration | Not completed locally because the backend import dependencies are unavailable; P3's committed generated schemas/types were used unchanged |
| Playwright contract E2E | 1 failed before scenario execution and 2 not run: missing Chromium headless shell. Official browser installation reports unsupported mac13-arm64 for this version. No passing E2E or axe result claimed |

Inspected an isolated build with a prominent synthetic-data banner and a local fixture API, outside the repository. The actual production routes have no fixture fallback. Through the built-in browser, exercised Replay selection → MCQ → free text → completion → GapCards generation/flip/local rating; inspected Transcript, Cohort and Autonomy. Checked 390×844 and 1280×800 layouts and light/dark themes. Found and fixed escaped table accessibility text causing mobile overflow, an Autonomy action squeezing the mobile concept title, and a malformed GitHub navigation link. The long-name confirmation dialog stays within a 390-pixel viewport. Preview uses a same-origin test proxy and does not prove production CORS, real STT, real provider results or real backend integration.

Remaining: real PostgreSQL/pgvector/Redis/API setup, migration and transcript import, professor/public/student end-to-end scenarios, supported-browser/axe and manual assistive-technology checks, actual STT, final CI/team review, then P4's real-flow demo. Richer Cohort semester/title/structural-gap data and actual automatic AI publication require backend work. See `docs/handover/P1.md`.

Final follow-up: clearing local history also records the highest allocated Signal sequence in the same IndexedDB transaction. Late accepted/duplicate acknowledgements and pending writes for earlier sequences cannot recreate erased signals; newly allocated signals still work. Confirmed the repaired mobile Autonomy titles use the full 308-pixel card content width at a 390-pixel viewport, instead of collapsing beside the action button. Final lint, TypeScript, 175 tests and production webpack build all passed after these fixes.

Implementation commit: `5c81f32816085ce9c31e78a96204a0f62b9ba03f` — `feat(frontend): integrate transcript replay and learning workflows`. Preceded by Cohort/Autonomy `2f828d7` and P3 integration `6deb064`, on `feat/p1-frontend-experience`. The branch is prepared for a draft PR; real-infrastructure acceptance remains open.

Publication attempt: `git push -u origin feat/p1-frontend-experience` failed because HTTPS Git could not obtain a username from this terminal. The authenticated GitHub connector could read the repository, but its first write attempt (create blob) returned HTTP 403, `Resource not accessible by integration`. No remote branch/commit/PR was created by that fallback, no remote CI ran for this P1 head, and main was not modified. All original local commits remain intact; a Git bundle, draft PR description and Russian completion report were prepared as local handoff artifacts. Publishing requires repository write authorization in Git or the connector.

## P1 GitHub publication — 2026-11-26

Resolved the earlier publication blocker after user-confirmed GitHub CLI device authentication. An initial credential save failed because the absent parent configuration directory could not be created; after granting the required filesystem access and repeating the device confirmation, authentication succeeded as `Nurzhigittt`. GitHub reports push permission for this repository. Configured the Git credential helper only in this repository, without changing global Git settings.

`git push -u origin feat/p1-frontend-experience` succeeded. Verified the remote branch at `18f14e7b2d1e6a5f90d971063b9c65194a89f6d7`, preserving the original local commits and P3 ancestry. Created draft PR #4: <https://github.com/Nurzhigittt/project-darisai/pull/4>, targeting main. No merge or deployment was performed. This follow-up changes documentation only; the implementation verification remains the 175 tests/lint/types/webpack build recorded above. Remote CI and real-infrastructure acceptance must be assessed separately from those local results.

First remote CI at `18f14e7`: frontend lint/types/tests/default production build, backend Ruff/mypy/unit/integration/security tests, and API/WebSocket contract drift checks passed in run <https://github.com/Nurzhigittt/project-darisai/actions/runs/45780544158>. E2E was still running when this entry was written. Secret scanning found one false positive: the literal mock Replay moment `fresh-signed-moment-12345678` in the network-recovery component test. Added only that exact commit/path/rule/line fingerprint to `.gitleaksignore`; no real credential, test directory or generic rule is exempted. The latest PR checks remain the authoritative final status.

## P2 backend completion (`feat/p2-backend-completion`)

- Integrated P3 at `c21446a` through the P2 branch; no history rewrite.
- Added migration `300_p2_completion.sql` and applied it to the local database.
- Clean database: 4 migrations, 19 public tables, pgvector 0.8.1.
- Phase 1 schema upgraded through all 4 migrations successfully.
- Added canonical concepts, insight decision history, generation deduplication, Handoff revoke/redeem counters and IP rate limit, autonomy eligibility, cohort structural gaps, and isolated demo sessions.
- Backend tests: **121 passed**; Ruff/mypy clean; frontend lint/typecheck/tests/build clean.
- 300-client load: 300/300, 0 errors, ack p95 14.71 ms, Signal-to-Ripple p95 396.84 ms, p99 468.60 ms; API working set ~164 MB and CPU ~13.8% of four cores during the sample.
- No Docker or cloud deployment was executed.

## P1 final integration and accessibility — 2026-11-26

Merged P2 `f2a312f` (which contains P3 `c21446a`) into `feat/p1-frontend-experience` as `6ba8322`, preserving history and the P1 CORS `PUT` plus P3 `X-Replay-Token` allowances. Regenerated OpenAPI and TypeScript contracts.

Completed the P2-facing UI: server decision history, Handoff link revocation and revoked state, Cohort structural gaps with canonical titles and explicit synthetic/observed/mixed provenance, autonomy eligibility/observation/whitelist timestamps and `AUTONOMY_NOT_ELIGIBLE` handling. Regenerated contracts are stable.

Accessibility root causes fixed without disabling axe rules: transient colour interpolation during theme changes, native dialog close re-entrancy, and a pause/resume control response closing the end-lecture dialog. All 16 Playwright tests pass, including the three previously failing mobile light/dark axe checks.

Actual verification:

| Check | Result |
| --- | --- |
| Frontend ESLint / TypeScript | Passed |
| Vitest | 188/188 in 17 files |
| Production build | Passed |
| Playwright E2E | 16/16 passed |
| Axe mobile light/dark | Passed |
| Backend Ruff / mypy / pytest | Passed; 127 tests |
| Contracts | Stable |
| Live P2 API | BriefNext/Handoff template, edit, approve, decisions, publish, redeem, revoke, structural gaps, autonomy eligibility, Replay, GapCards |
| Live P2 UI | Brief history, structural gaps, autonomy eligibility rendered from real API |

Raw live acceptance: `artifacts/p1/live-p2.json`. Provider calls were disabled; AI source was `template`, not `live`. No deployment or paid provider request was performed.



## Official brand identity — 2026-11-26

Reworked the repository presentation around the supplied stylized **ä** mark and official palette (Mint Cream, Vintage Berry, Jet Black, Yale Blue, Rose Kiss). The high-resolution supplied icon was traced into a transparent SVG/PNG mark; the wordmark uses the bundled Geologica variable font. Replaced the JPEG icons with real PNG PWA/favicon/Apple icons and regenerated the social preview.

Added:
- light/dark hero banners and 1280×640 social previews;
- workflow, Signal → Ripple, Axiom architecture and verified-metrics diagrams;
- an illustrative Signal → Ripple GIF;
- actual production-build screenshots from a local synthetic run;
- English, Russian and Kazakh READMEs plus brand/onboarding guides;
- issue templates and a revised PR template.

Replaced the orange danger/attention tokens with Vintage Berry/Rose Kiss so the product UI stays inside the official palette.

Verification after the change: frontend ESLint, TypeScript, **188 unit tests**, production build and **16/16 Playwright E2E** passed, including axe light/dark and the real API Signal → Ripple workflow. Backend regression remained 127 tests. The screenshot run used synthetic lecture/student data and the template AI path.

Repository description/topics/social-preview settings were prepared but the authenticated API token returned 404 for repository administration, so remote metadata was not changed. The social preview asset is committed at `brand/social/social-preview-light.png` (1280×640); it still needs to be uploaded in GitHub repository settings by a maintainer with admin access. No deployment was performed.

## Final integration and local AI — 2026-11-26

Merged the V3 frontend design (`eea9de8`) into the official brand branch manually. Kept the brand palette, logo, metadata, screenshots and README system while applying V3's app-wide Geologica layout, surfaces and responsive components. Replaced the V3 danger colour with the official Vintage Berry action token. All P1/P2 behaviour, decision history, Handoff revocation, Cohort structural gaps and Autonomy eligibility remain intact.

Regenerated framed README screenshots from the final V3 build with baked rounded corners, borders, shadows and consistent spacing (`scripts/render_readme_assets.py`). Added login, join, transcript, local learning library, public Handoff and Replay captures plus a desktop/mobile composite.

Added an Ollama local LLM provider (`AXIOM_LLM_PROVIDER=ollama`) that uses `http://127.0.0.1:11434/v1`, no cloud API key and no silent cloud fallback. Actual integrated generation with `qwen2.5:1.5b` returned `source=live`, a validated cited concept and one citation in **33.69 s**. Evidence: `artifacts/evals/local/ollama-smoke.json`; limitations: `docs/LOCAL_AI.md`. Local Faster-Whisper `small` CPU INT8 was subsequently installed and verified through the audio API.

Final local checks after integration: backend **127 tests**, Ruff/mypy clean; frontend **188 tests**, ESLint/TypeScript clean; production build passed; Playwright **16/16** including real API Signal → Ripple and axe light/dark. Docker is not installed and no cloud/billing authorization is available, so no container or public deployment was run. Physical smartphone testing remains blocked on a public HTTPS URL; the manual checklist is in `docs/SMARTPHONE_ACCEPTANCE.md`.

## Local STT and judge demo — 2026-11-26

Implemented a CPU INT8 Faster-Whisper adapter (`faster-whisper==1.2.1`, `av==16.0.1`, model `small`) and wired it into the existing audio-chunk ingestion API. Actual integrated results: EN 13.91 s, RU 10.35 s, KK 9.13 s, all `status=completed`, one timestamped segment and one embedding; Kazakh small-model output is recognizable but imperfect. No cloud provider was configured and the local adapter has no HTTP client. Evidence: `artifacts/evals/local/local-stt-api.json` and `faster-whisper-smoke.json`.

Benchmarked local Ollama `qwen2.5:1.5b`: baseline BriefNext 33.69 s; tuned one-concept BriefNext 28.18 s; longer Handoff 91.10 s. Added local max-token/keep-alive controls. Correctness and citation validation preserved; local long-form latency is still not interactive. Evidence: `artifacts/evals/local/ollama-latency.json`.

Implemented and ran the real 40-student backend demo (`scripts/judge_demo.py`): 40/40 WebSocket clients, 40 accepted signals, 41 Ripple updates, Replay, GapCards, template BriefNext/Handoff, Cohort Memory and reset in 87.53 s. Evidence: `artifacts/evals/local/judge-demo-90s.json`. P4's separate simulator UI/branch remains absent; no scripted animation was substituted.

Docker and public deployment remain blocked (no Docker executable, no authorized infrastructure); physical smartphone testing remains blocked on a public HTTPS URL.

## Publication verification — 2026-11-26

Merged PR #6 with explicit team authorization into main as `0046763fa25f04d6f329aa883a8e53a757d976ee`; PR #5 is an ancestor and automatically closed as merged. Main CI and E2E passed. No implementation scope was added.

Started the production application with real isolated PostgreSQL/pgvector and Redis, FastAPI, local ONNX embeddings and Faster-Whisper configuration. A temporary application-only HTTPS tunnel passed HTTP, CORS allow/deny, WebSocket Signal and origin rejection, development-invite rejection and QR URL checks. All 16 Playwright tests passed against the public URL in 2.0 minutes. Physical iPhone step results remain unconfirmed.

The 40-student template demonstration passed in 85.55 s, including 40 accepted signals, 42 Ripple updates and reset. A separate DeepSeek run with 10 students passed in 30.00 s with live BriefNext/Handoff. Raw sanitized evidence is under `artifacts/evals/publication/`.

Pre-publication local checks: Ruff 0.14.5 passed (the newer host Ruff 0.15.20 reports two ASYNC240 findings; the repository-pinned binary was used); mypy passed for 84 source files; pytest 127 passed in 27.38 s; frontend ESLint/TypeScript passed, 188 tests passed, production webpack build passed. Reused external node_modules caused standalone tracing warnings; the verified deployment uses next start with installed dependencies, not the standalone export.

Description/topics updates returned HTTP 404 for the push-only account. Social preview requires an administrator. Permanent hosting and Docker remain unverified. See `docs/FINAL_PUBLICATION.md` for the publication boundary.

## Roadmap Stage 1 — UI/UX improvements (branch `feat/stage-1-ui-ux`)

- **1.1** Removed the technical transcript screen (`/transcript/[lectureId]`, `features/transcript`, its dictionary and tests) and every link to it (professor home, summary, BriefNext). No replacement upload/status UI was added. Backend transcript/audio endpoints and the API client wrappers are untouched for Stage 2.
- **1.2** Reworded messages that pointed to the removed screen (`brief.insufficientEvidence`, `replay.noEvidence`); removed dead stale keys (`student.replaySoon*`, `summary.futureAI*`, `gapcards.templateNotice`, `replay.templateNote`); one name for the section — "Course memory / Память курса / Курс жады" — in the page title, the course link and the document title; GapCards screen now uses the shared `SiteHeader`.
- **1.3** Cards live in one section, **My materials** (`/materials`, `/materials/[lectureId]`); `/gapcards*` permanently redirects (308). Navigation, landing and footer links, Replay link and the student screen were updated; the cards screen links back to the section. Service-worker cache bumped to `daris-shell-v6` so stale cached routes are dropped.
- **1.4** Course memory no longer shows synthetic data: SQL excludes demo-session lectures and `cohort_stats.synthetic = true` rows; the UI renders only `observed` gaps; `scripts/seed_cohort_demo.py` removed; docs updated. The `provenance` enum is unchanged (contract stability). The existing empty state is shown when there is no real history.
- **1.5** `/status` removed from the header, mobile menu, footer and landing footer. The page and the backend endpoint stay (monitoring, e2e axe check) but are `noindex` and unlinked.
- **1.6** Join **link** and join **code** now have separate handlers, buttons, success messages and manual-copy fallback (`QRCodePanel`); BriefNext link copy says "Link copied"; shared `lib/clipboard.ts`.

Verification (local, this run):

- Frontend: ESLint clean, `tsc --noEmit` clean, **180 unit tests passed** (baseline before changes: 189; the transcript screen's tests were removed, new tests added for copy link/code, navigation and cohort provenance), `next build` passed. Production-server smoke test: `/gapcards` → 308 `/materials`, `/gapcards/abc` → 308 `/materials/abc`, `/transcript/abc` → 404, `/status` → 200, no `/status` link in landing/privacy HTML.
- Backend: Ruff clean, mypy clean (84 files), **106 unit tests passed**. Integration tests (including the rewritten cohort provenance tests) were **not run**: no PostgreSQL/pgvector server in this environment.
- Playwright E2E was **not run** (needs a running API and web server). `e2e/landing-design.spec.ts` was updated for `/materials`.
- Not done: README gallery screenshots (`transcript.png`, `gapcards-library.png`) still show the old UI and must be regenerated.

## Roadmap Stage 1.5 — frontend refactoring (branch `refactor/frontend-hooks`)

Stacked on `feat/stage-1-ui-ux`. No backend, contract or AI pipeline change. Audit, hook API, what stayed local and why: [FRONTEND_REFACTORING.md](FRONTEND_REFACTORING.md).

- **Session management:** `useProfessorSession` (require / expire / sign out / 401) and `useProtectedProfessorSession` (binds loaded data to one account, reconciles a new login in this or another tab). The account-binding code that existed twice in BriefNext and Autonomy now exists once.
- **Request management:** `useRequestLifecycle` (named `AbortController` slots, mounted flag, abort on unmount) and `useApiResource` (loading / error / data, stale-result protection, reload) replace the copied mounted / controller / `cancelled` logic.
- **Offline state:** `useOnlineStatus` / `isBrowserOnline` replace seven copies of the `navigator.onLine` effect.
- **Helpers:** `api/errors` (`isUnauthorized`, `isNetworkError`, `isUncertainOutcome`) and `storage/access` (replay and signal token expiry); `PROFESSOR_SESSION_KEY` is exported.
- **Migrated:** BriefNext, Autonomy, course memory, professor home, professor live (401 and expiry only), lecture summary, presentation, privacy, status, GapCards, Replay, join, Handoff and the student lecture screen. Course memory keeps its own account-change policy; GapCards, Replay and Handoff keep their local abort bookkeeping (see the document).
- **Behaviour:** unchanged apart from three documented differences, the notable one being that a 401 on the presentation screen now clears the stored session like every other screen.

Verification (local, this run):

- ESLint clean, `tsc --noEmit` clean, **268 unit tests passed in 31 files** (180 at the end of Stage 1; the 88 new tests are 39 characterization tests for screens that had none, written and run against the unchanged code first, and 49 unit tests for the hooks and helpers, including React StrictMode cases). The existing BriefNext (41), Autonomy (32), course memory (16), GapCards (19), Replay (16) and Handoff (9) suites pass without edits. `next build` passed and emits 18 page routes.
- StrictMode differential: all feature tests run with `reactStrictMode: true` on the code before and after the refactoring. The same 29 tests fail in both runs (they count `fetch` calls that StrictMode doubles); no test fails only after the refactoring.
- Production smoke (`next start`, headless Chromium, API mocked at the network layer): **33 of 33 checks passed**. All 18 page routes render without page or console errors (HTTP 200 for the 17 opened directly; `/s/[lectureId]` was reached through the in-app redirect after joining through the UI, which also seeds the IndexedDB session for the other student routes); the offline banner appears and disappears on real offline / online transitions on seven screens (join, Handoff, GapCards, Replay, BriefNext, Autonomy, course memory); a 401 redirects to `/login` and clears the session on six professor screens; BriefNext reloads under the new token when another tab signs in and leaves to `/login` when another tab signs out. The realtime socket target did not exist in this harness, so live Ripple updates were not exercised.
- Backend: untouched, tests **not run**. Playwright E2E suite: **not run** (needs a running API and web server). The smoke script is a one-off check and is not committed.
- Not done: the GapCards / Replay / Handoff request bookkeeping is still local; README gallery screenshots from Stage 1 still need regenerating.

## Roadmap Stage 1 follow-up — technical links removed from the footers (branch `feat/materials-pipeline`)

Roadmap 1.5 asks for technical elements to leave the user navigation. The shared footer and the landing footer still linked the raw OpenAPI JSON ("API contract") and the raw privacy-manifest JSON ("Machine-readable manifest"). Both links are removed, together with their now-unused dictionary keys (EN/RU/KK) and the unused `API_URL` imports. The endpoints stay; the privacy page still links the manifest next to its human-readable summary.

Verification (local, this run):

- Two new tests (shared footer, landing footer) failed before the change for the expected reason (each received the two `/api/v1/…` links) and pass after it.
- ESLint clean, `tsc --noEmit` clean, **270 unit tests passed in 31 files** (268 before), `next build` passed and emits the same 18 page routes.
- Backend untouched. Playwright E2E not run (needs a running API and web server).
