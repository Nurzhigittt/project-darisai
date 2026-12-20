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

The 300-client p95 is below the 500 ms target by 6.75 ms. This is a narrow margin; p99 is above target. See `docs/reports/PERFORMANCE_REPORT.md` for limits.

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

Replaced the active header, browser and installed-app icon references with exports of the supplied PNG. The canonical `brand/source/app-icon.png` is byte-identical to the user's original; 64/180/192/512-pixel exports preserve the image composition and background. Removed the old SVG favicon, added `src/app/icon.png`, and updated the exporter to derive future icons from the checked-in artwork. New asset filenames avoid the previous Next image-optimizer cache; service-worker cache version v5 refreshes the manifest and app-shell assets.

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

Added an Ollama local LLM provider (`AXIOM_LLM_PROVIDER=ollama`) that uses `http://127.0.0.1:11434/v1`, no cloud API key and no silent cloud fallback. Actual integrated generation with `qwen2.5:1.5b` returned `source=live`, a validated cited concept and one citation in **33.69 s**. Evidence: `artifacts/evals/local/ollama-smoke.json`; limitations: `docs/guides/LOCAL_AI.md`. Local Faster-Whisper `small` CPU INT8 was subsequently installed and verified through the audio API.

Final local checks after integration: backend **127 tests**, Ruff/mypy clean; frontend **188 tests**, ESLint/TypeScript clean; production build passed; Playwright **16/16** including real API Signal → Ripple and axe light/dark. Docker is not installed and no cloud/billing authorization is available, so no container or public deployment was run. Physical smartphone testing remains blocked on a public HTTPS URL; the manual checklist is in `docs/guides/SMARTPHONE_ACCEPTANCE.md`.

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

Description/topics updates returned HTTP 404 for the push-only account. Social preview requires an administrator. Permanent hosting and Docker remain unverified. See `docs/reports/FINAL_PUBLICATION.md` for the publication boundary.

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

Stacked on `feat/stage-1-ui-ux`. No backend, contract or AI pipeline change. Audit, hook API, what stayed local and why: [FRONTEND_REFACTORING.md](architecture/FRONTEND_REFACTORING.md).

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

## Roadmap Stage 2 part 1 — Materials Pipeline, PDF from upload to citations (branch `feat/materials-pipeline`)

Tasks 1–21 of the part-1 plan are committed up to `fd3253d`. This entry records the final verification run on 12 December 2026 (Asia/Qyzylorda, UTC+05:00). Every block below is command output from this run unless it says otherwise. Output is trimmed only where a line reads `…`; nothing else is changed. `exit=` lines are printed by the capturing shell (`echo "exit=$?"`). Anything that was not run says "not run".

Environment: macOS 27.2.1 (arm64), Python 3.12.16 (`~/.venvs/darisai-312`), Ruff 0.14.5, mypy 1.18.2, Node 25.4.0, pnpm 12.4.1, Docker 29.9.3, Docker Compose v5.7.1. PostgreSQL 16 with pgvector (`pgvector/pgvector:pg16`) and Redis 7 run as the Compose `db` and `redis` services. Tests use `TEST_DATABASE_URL=postgresql://daris:daris@127.0.0.1:5433/daris_test` and `TEST_REDIS_URL=redis://127.0.0.1:6380/15`.

Working tree: HEAD `fd3253d` plus the owner's uncommitted version bump from 0.1.0 to 0.2.0 in seven files (`backend/app/api/v1/system.py`, `backend/app/main.py`, `backend/app/schemas/common.py`, `backend/pyproject.toml`, `docs/contracts/openapi.json`, `frontend/package.json`, `frontend/src/lib/api/types.gen.ts`). The bump is in no commit on this branch. The gate (A) and the Docker images (E) were built from this working tree and include it. The drift check (B) ran on a clean checkout of HEAD.

### A. Full gate

Backend, from `backend/`. The one pytest warning, here and in every run below, is Starlette's `httpx` deprecation notice raised from `fastapi.testclient`.

```
$ ruff check app tests evals
All checks passed!
exit=0
$ mypy app
Success: no issues found in 101 source files
exit=0
$ pytest -q
........................................................................ [ 19%]
…
..............                                                           [100%]
=============================== warnings summary ===============================
…
374 passed, 1 warning in 37.93s
exit=0
```

Frontend, from `frontend/`:

```
$ pnpm lint
$ eslint .
exit=0
$ pnpm typecheck
$ tsc --noEmit
exit=0
$ pnpm test
$ vitest run
…
 Test Files  32 passed (32)
      Tests  274 passed (274)
   Start at  15:51:41
   Duration  8.74s (environment 40%, tests 31%, setup 16%, import 10%, transform 3%, worker 1%)
…
exit=0
$ pnpm build
$ next build
▲ Next.js 16.4.6 (Turbopack)
…
✓ Compiled successfully in 1309ms
  Running TypeScript ...
  Finished TypeScript in 3.1s ...
…
✓ Generating static pages using 7 workers (12/12) in 210ms
  Finalizing page optimization ...
…
exit=0
```

The build's route table lists 20 entries: 18 page routes plus `/_not-found` and `/icon.png`. Vitest ran 274 tests; the previous entry had 270.

### B. Contract drift

The owner's uncommitted bump changes both generated contract files in the working tree, so the check ran in a temporary detached worktree of HEAD instead: the contracts were regenerated there, compared with the committed files, and the worktree was then removed.

```
$ git worktree add --detach <scratch>/drift-head HEAD
Preparing worktree (detached HEAD fd3253d)
HEAD is now at fd3253d fix(backend): share one embedding provider across the benchmark runs
exit=0
$ git rev-parse HEAD
fd3253d4a36044c6a18f01b2dab0f9fe10ba7046
$ ~/.venvs/darisai-312/bin/python -I scripts/export_schemas.py
Exported OpenAPI, WebSocket schema and fixtures.
exit=0
$ <main worktree>/frontend/node_modules/.bin/openapi-typescript docs/contracts/openapi.json -o frontend/src/lib/api/types.gen.ts
✨ openapi-typescript 7.13.0
🚀 docs/contracts/openapi.json → frontend/src/lib/api/types.gen.ts [91.8ms]
exit=0
$ git status --porcelain
exit=0
$ git diff --exit-code
exit=0
$ git worktree remove <scratch>/drift-head
exit=0
```

### C. Mutation checks

Procedure for each check: make one edit, run the named test file(s) with `pytest -q <files> -rf --tb=line`, restore the edit, confirm with `git diff --exit-code <file>`, then rerun green with `pytest -q <files>`. Every run also passed `-p no:cacheprovider`, which the `$` lines below omit. All paths are under `backend/`. The tests that actually failed are recorded. Where they differ from the plan's prediction, this entry says so instead of reshaping a check until the predicted test fails, because a mutation check is evidence only as it actually ran.

**Check 1: `Claim._fenced` without the `locked_by` condition** (`app/materials/claim.py`).

1a is the literal deletion the plan asks for:

```
-            "WHERE id = $1 AND locked_by = $2"
+            "WHERE id = $1"
$ pytest -q tests/integration/test_materials_claim.py tests/integration/test_materials_worker.py -rf --tb=line
.....FFFFFFFFFF...FFFFFFF..FFFFFF.FFFFF.FF                               [100%]
=================================== FAILURES ===================================
asyncpg/protocol/protocol.pyx:161: asyncpg.exceptions.IndeterminateDatatypeError: could not determine data type of parameter $2
…
asyncpg/protocol/prepared_stmt.pyx:149: asyncpg.exceptions._base.InterfaceError: the server expects 1 argument for this query, 2 were passed
…
=========================== short test summary info ============================
FAILED tests/integration/test_materials_claim.py::test_heartbeat_extends_the_lease
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[heartbeat]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[set_step]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[set_progress]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[put_checkpoint]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[record_probe]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[complete]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[fail]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[schedule_retry]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[release]
FAILED tests/integration/test_materials_claim.py::test_schedule_retry_keeps_processing_clears_the_lock_and_delays
FAILED tests/integration/test_materials_claim.py::test_release_returns_the_attempt_and_keeps_the_checkpoint
FAILED tests/integration/test_materials_claim.py::test_complete_clears_checkpoint_error_and_lock_and_sets_finished_at
FAILED tests/integration/test_materials_claim.py::test_fail_records_step_code_and_finish_time_and_keeps_checkpoint
FAILED tests/integration/test_materials_claim.py::test_put_checkpoint_merges_keys
FAILED tests/integration/test_materials_claim.py::test_record_probe_writes_columns_and_checkpoint
FAILED tests/integration/test_materials_claim.py::test_set_progress_stores_unit_done_total
FAILED tests/integration/test_materials_worker.py::test_run_once_processes_one_material_to_completion
FAILED tests/integration/test_materials_worker.py::test_two_workers_never_process_the_same_material
FAILED tests/integration/test_materials_worker.py::test_a_crashed_worker_is_replaced_without_duplicate_fragments[extract]
FAILED tests/integration/test_materials_worker.py::test_a_crashed_worker_is_replaced_without_duplicate_fragments[index]
FAILED tests/integration/test_materials_worker.py::test_lease_lost_mid_attempt_stops_the_slow_attempt[fence]
FAILED tests/integration/test_materials_worker.py::test_lease_lost_mid_attempt_stops_the_slow_attempt[heartbeat]
FAILED tests/integration/test_materials_worker.py::test_shutdown_releases_a_running_attempt_after_the_grace_period
FAILED tests/integration/test_materials_worker.py::test_shutdown_lets_a_running_attempt_finish_within_the_grace_period
FAILED tests/integration/test_materials_worker.py::test_deleting_a_material_during_processing_leaves_nothing
FAILED tests/integration/test_materials_worker.py::test_a_failed_lease_renewal_is_retried_on_the_next_tick
FAILED tests/integration/test_materials_worker.py::test_run_survives_a_failing_iteration_and_keeps_processing
FAILED tests/integration/test_materials_worker.py::test_the_key_is_renewed_while_a_long_attempt_runs
FAILED tests/integration/test_materials_worker.py::test_an_unreachable_redis_never_stops_the_worker
30 failed, 12 passed, 1 warning in 53.15s
exit=1
```

Deleting the condition leaves `$2` unreferenced, so PostgreSQL rejects every fenced write. Both tests the plan names do fail, but on that parameter error, not because a stale lease holder was allowed to write. 1a therefore does not test the fence itself.

1b removes the condition but keeps the parameter typed. This variant is my addition, not part of the plan:

```
-            "WHERE id = $1 AND locked_by = $2"
+            "WHERE id = $1 AND $2::text IS NOT NULL"
$ pytest -q tests/integration/test_materials_claim.py tests/integration/test_materials_worker.py -rf --tb=line
......FFFFFFFFF.................F.........                               [100%]
=================================== FAILURES ===================================
…/backend/tests/integration/test_materials_claim.py:134: Failed: DID NOT RAISE <class 'app.materials.types.LeaseLost'>
…
…/lib/python3.12/asyncio/timeouts.py:115: TimeoutError
…
=========================== short test summary info ============================
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[heartbeat]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[set_step]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[set_progress]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[put_checkpoint]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[record_probe]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[complete]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[fail]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[schedule_retry]
FAILED tests/integration/test_materials_claim.py::test_every_fenced_write_raises_lease_lost_after_takeover[release]
FAILED tests/integration/test_materials_worker.py::test_lease_lost_mid_attempt_stops_the_slow_attempt[heartbeat]
10 failed, 32 passed, 1 warning in 12.16s
exit=1
```

With the fence condition gone, `test_every_fenced_write_raises_lease_lost_after_takeover` fails for all nine fenced writes, as the plan predicted: the stale holder's write is no longer refused. `test_lease_lost_mid_attempt_stops_the_slow_attempt[heartbeat]` also fails, with a `TimeoutError`. **`test_deleting_a_material_during_processing_leaves_nothing` passes under 1b.** A deleted row fails the `WHERE id = $1` match whatever the `locked_by` condition says, so that test cannot detect this mutation. This differs from the plan's prediction. The gap was already suspected when the plan was checked before this run, which is why the procedure records the tests that actually fail.

Restored:

```
$ git diff --exit-code app/materials/claim.py
exit=0
$ pytest -q tests/integration/test_materials_claim.py tests/integration/test_materials_worker.py
..........................................                               [100%]
…
42 passed, 1 warning in 7.18s
exit=0
```

**Check 2: `_assert_replayable` without `AND kind = 'transcript'`** (`app/axiom/replay.py`). The predicted test fails:

```
-            "WHERE lecture_id = $1 AND kind = 'transcript'",
+            "WHERE lecture_id = $1",
$ pytest -q tests/integration/test_fragment_readers.py -rf --tb=line
...F..                                                                   [100%]
=================================== FAILURES ===================================
…/backend/tests/integration/test_fragment_readers.py:95: AssertionError: assert 'TRANSCRIPT_EVIDENCE_REQUIRED' == 'TRANSCRIPT_REQUIRED'
…
=========================== short test summary info ============================
FAILED tests/integration/test_fragment_readers.py::test_pdf_only_lecture_is_not_replayable
1 failed, 5 passed, 1 warning in 0.80s
exit=1
$ git diff --exit-code app/axiom/replay.py
exit=0
$ pytest -q tests/integration/test_fragment_readers.py
......                                                                   [100%]
…
6 passed, 1 warning in 0.60s
exit=0
```

**Check 3: `Indexer.replace` without `DELETE FROM transcript_segments WHERE material_id`** (`app/materials/indexer.py`). The predicted test fails. The failure comes from the unique index on `(material_id, ordinal)`, which refuses the second set before the test's own count assertion is reached:

```
-            await connection.execute(
-                "DELETE FROM transcript_segments WHERE material_id = $1", claim.material_id
-            )
$ pytest -q tests/integration/test_materials_indexer.py -rf --tb=line
..F.....                                                                 [100%]
=================================== FAILURES ===================================
asyncpg/protocol/protocol.pyx:254: asyncpg.exceptions.UniqueViolationError: duplicate key value violates unique constraint "transcript_segments_material_ordinal_idx"
…
=========================== short test summary info ============================
FAILED tests/integration/test_materials_indexer.py::test_second_replace_leaves_exactly_the_new_set
1 failed, 7 passed, 1 warning in 0.68s
exit=1
$ git diff --exit-code app/materials/indexer.py
exit=0
$ pytest -q tests/integration/test_materials_indexer.py
........                                                                 [100%]
…
8 passed, 1 warning in 0.91s
exit=0
```

**Check 4: `DocumentFragment.verify` without the page comparison** (`app/axiom/models.py`). The predicted test fails:

```
-        if claimed_page is not None and claimed_page != self.page:
-            return f"Citation {self.segment_id} page does not match the fragment."
$ pytest -q tests/unit/test_axiom_fragments.py -rf --tb=line
.F.............                                                          [100%]
=================================== FAILURES ===================================
…/backend/tests/unit/test_axiom_fragments.py:92: AssertionError: assert DocumentCitation(kind='document', segment_id=UUID('55555555-5555-4555-8555-555555555555'), material_id=UUID('33333333-3333-4333-8333-333333333333'), page=12, quote='Isolation levels') == 'Citation 55555555-5555-4555-8555-555555555555 page does not match the fragment.'
…
=========================== short test summary info ============================
FAILED tests/unit/test_axiom_fragments.py::test_document_citation_with_the_wrong_page_is_rejected
1 failed, 14 passed, 1 warning in 0.20s
exit=1
$ git diff --exit-code app/axiom/models.py
exit=0
$ pytest -q tests/unit/test_axiom_fragments.py
...............                                                          [100%]
…
15 passed, 1 warning in 0.25s
exit=0
```

After the four checks, `git status --short` listed only the owner's seven files.

### D. Retrieval benchmark with the real e5 model

From `backend/`, the command `make eval` runs, wrapped in `/usr/bin/time -p` (the timestamps come from `date`):

```
$ /usr/bin/time -p ~/.venvs/darisai-312/bin/python -m evals.runner
start 2026-12-12 15:55:46 +0500
Warning: You are sending unauthenticated requests to the HF Hub. Please set a HF_TOKEN to enable higher rate limits and faster downloads.
retrieval cases=30 best=hybrid_temporal recall@4=0.8667 mrr=0.7
{"dense": {"ru": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.9}, "en": {"cases": 10.0, "recall@4": 0.6, "mrr": 0.3917}, "kk": {"cases": 10.0, "recall@4": 0.6, "mrr": 0.425}}, "lexical": {"ru": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.7833}, "en": {"cases": 10.0, "recall@4": 0.6, "mrr": 0.6}, "kk": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.7833}}, "hybrid": {"ru": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.825}, "en": {"cases": 10.0, "recall@4": 0.8, "mrr": 0.4417}, "kk": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.6}}, "hybrid_no_expansion": {"ru": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.7833}, "en": {"cases": 10.0, "recall@4": 0.6, "mrr": 0.3917}, "kk": {"cases": 10.0, "recall@4": 0.5, "mrr": 0.4}}, "hybrid_temporal": {"ru": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.85}, "en": {"cases": 10.0, "recall@4": 0.8, "mrr": 0.575}, "kk": {"cases": 10.0, "recall@4": 0.9, "mrr": 0.675}}}
{"fragments": 12, "exact": {"cases": 10, "lexical": {"recall@4": 1.0, "mrr": 1.0}, "dense": {"recall@4": 1.0, "mrr": 1.0}, "hybrid": {"recall@4": 1.0, "mrr": 1.0}}, "paraphrase": {"cases": 10, "lexical": {"recall@4": 0.0, "mrr": 0.0}, "dense": {"recall@4": 1.0, "mrr": 0.9}, "hybrid": {"recall@4": 1.0, "mrr": 0.7083}}}
guardrail cases=10 passed=10
wrote …/darisai-stage2/artifacts/evals/eval-20261212T105641Z.json
real 54.87
user 4.36
sys 2.55
exit=0
end 2026-12-12 15:56:41 +0500
```

- The run downloaded `intfloat/multilingual-e5-small` (`onnx/model_O4.onnx`) from Hugging Face into the git-ignored `backend/.model_cache`; `du -sh backend/.model_cache` afterwards printed `241M`.
- **Documents (PDF fragments).** Exact queries score Recall@4 1.0 and MRR 1.0 for lexical, dense and hybrid. On paraphrases, lexical scores 0.0 / 0.0, dense 1.0 / 0.9 and hybrid 1.0 / 0.7083.
- The transcript part reproduces the figures already in `RETRIEVAL_BENCHMARK.md` exactly. All 10 guardrail cases passed.
- The raw result `artifacts/evals/eval-20261212T105641Z.json` is a new file (no existing artifact changed) and is committed with this entry.
- `RETRIEVAL_BENCHMARK.md` "PDF fragments" now carries these numbers.

### E. Docker image and Compose `worker` service

All commands ran from the repository root (Compose project `daris-ai`). Only `api` and `worker` were built and recreated. `db`, `redis` and `web` were not touched, and no volume was removed. `migrate` was started once as a side effect of `docker compose start worker`; see step 5.

**1. Build.** `--progress=plain` was added for readable logs. Build time was 15:57:18–15:57:33. The dependency layer (`pip install -r requirements.lock`) came from the build cache, and the `COPY app` layer onward was rebuilt. The images include the owner's uncommitted version bump: `/api/v1/status` reports `"version":"0.2.0"`.

```
$ docker compose --progress=plain build api worker
…
#12 [api 5/9] RUN pip install --no-cache-dir -r requirements.lock
#12 CACHED

#13 [api 6/9] COPY app ./app
#13 DONE 0.1s

#14 [api 7/9] COPY migrations ./migrations
#14 DONE 0.0s

#15 [api 8/9] RUN mkdir -p /home/daris/.cache/daris && chown -R daris:daris /app /home/daris/.cache
#15 DONE 0.9s

#16 [api 9/9] RUN mkdir -p /var/lib/daris/materials && chown -R daris:daris /var/lib/daris
#16 DONE 0.3s
…
#17 naming to docker.io/library/daris-ai-worker:latest done
…
#18 naming to docker.io/library/daris-ai-api:latest done
…
 Image daris-ai-api Built 
 Image daris-ai-worker Built 
exit=0
```

**2. Recreate `api` and `worker` only.**

```
$ docker compose up -d --no-deps api worker
 Container daris-ai-api-1 Recreate 
 Container daris-ai-worker-1 Recreate 
 Container daris-ai-worker-1 Recreated 
 Container daris-ai-api-1 Recreated 
 Container daris-ai-worker-1 Starting 
 Container daris-ai-api-1 Starting 
 Container daris-ai-worker-1 Started 
 Container daris-ai-api-1 Started 
exit=0
$ docker compose ps
NAME                IMAGE                    COMMAND                  SERVICE   CREATED          STATUS                            PORTS
daris-ai-api-1      daris-ai-api             "uvicorn app.main:ap…"   api       6 seconds ago    Up 4 seconds (health: starting)   0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp
daris-ai-db-1       pgvector/pgvector:pg16   "docker-entrypoint.s…"   db        2 weeks ago      Up About an hour (healthy)        0.0.0.0:5433->5432/tcp, [::]:5433->5432/tcp
daris-ai-redis-1    redis:7-alpine           "docker-entrypoint.s…"   redis     2 days ago       Up About an hour (healthy)        0.0.0.0:6380->6379/tcp, [::]:6380->6379/tcp
daris-ai-web-1      daris-ai-web             "docker-entrypoint.s…"   web       58 minutes ago   Up 58 minutes                     0.0.0.0:3000->3000/tcp, [::]:3000->3000/tcp
daris-ai-worker-1   daris-ai-worker          "python -m app.worker"   worker    6 seconds ago    Up 5 seconds                      8000/tcp
```

**3. Worker start and `/status`.** The `/health` and `/ready` checks answered 200 before these two commands.

```
$ docker compose logs --no-color --tail 50 worker
worker-1  | {"ts":"2026-12-12T10:57:45.436321+00:00","level":"INFO","logger":"daris.materials","message":"material worker started","request_id":"-","event":"worker_started"}
worker-1  | {"ts":"2026-12-12T10:57:45.446931+00:00","level":"INFO","logger":"daris.materials","message":"materials purged","request_id":"-","event":"materials_purged"}
$ curl -s http://localhost:8000/api/v1/status
{"status":"ok","environment":"development","version":"0.2.0","timestamp":"2026-12-12T10:57:57.098832Z","components":[{"name":"PostgreSQL","status":"available","detail":null,"latency_ms":0.75},{"name":"Redis","status":"available","detail":null,"latency_ms":0.35},{"name":"WebSocket gateway","status":"available","detail":"Public WebSocket fan-out uses Redis Pub/Sub.","latency_ms":null},{"name":"Axiom embedding","status":"degraded","detail":"intfloat/multilingual-e5-small; lazy, not loaded","latency_ms":null},{"name":"Materials worker","status":"available","detail":null,"latency_ms":null}],"websocket_connections":0,"accepted_signals_total":0,"rejected_signals_total":0,"limits":{"signal_cooldown_ms":15000,"ripple_window_ms":20000,"ripple_active_window_ms":60000,"ripple_broadcast_max_hz":2,"ws_max_message_bytes":4096,"signal_bucket_ms":10000,"axiom_retrieval_mode":"hybrid","axiom_daily_generation_budget":100,"axiom_replay_requests_per_token":40,"axiom_llm_provider":"disabled","axiom_llm_usage":{}}}
```

**4. End to end through the containers.**

The professor logged in through `POST /api/v1/auth/professor` with the seeded development invite (`SEED_PROFESSOR_INVITE_CODE` in `.env`). The bearer token was written to a `0600` header file for curl, never printed, and deleted afterwards. A dedicated lecture was created in the existing course rather than reusing one of the owner's lectures. The output below comes from small client scripts kept outside the repository:

```
POST /auth/professor -> 200
POST /lectures -> 201
lecture_id 87cd8d63-b2a3-4e6d-8f25-802644124070 status scheduled
```

Upload. The fixture's SHA-256 is `7aed00ddff7da054b8037dc87cc4536e6bc18b44e2ab7344ea3f26ac64f12e3d`:

```
$ curl -s -w '\nhttp=%{http_code}\n' -H @<header file: Authorization: Bearer <redacted>> -F "file=@backend/tests/fixtures/pdf/lecture-ru-kk-en.pdf;type=application/pdf" http://localhost:8000/api/v1/lectures/87cd8d63-b2a3-4e6d-8f25-802644124070/materials
{"id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564","lecture_id":"87cd8d63-b2a3-4e6d-8f25-802644124070","kind":"pdf","status":"uploaded","step":null,"filename":"lecture-ru-kk-en.pdf","mime_type":"application/pdf","size_bytes":19652,"language":"ru","offset_ms":0,"duration_ms":null,"page_count":null,"fragment_count":0,"degraded":false,"progress":null,"warnings":[],"error_code":null,"retrying":false,"original_available":true,"created_at":"2026-12-12T10:59:06.772097Z","updated_at":"2026-12-12T10:59:06.772097Z","finished_at":null}
http=202
```

Polling `GET /api/v1/materials/{id}` every second, with a 180 s deadline. Only state changes were printed, and the final body is shown without `lecture_id`, `filename`, `offset_ms`, `duration_ms` and `updated_at`:

```
t=   0.0s http=200 status=processing step=index
t=  48.7s http=200 status=completed step=None
final after 48.7s:
{
 "id": "ac979e9b-9f61-44e4-bc23-24ec2f20d564",
 "kind": "pdf",
 "status": "completed",
 "step": null,
 "mime_type": "application/pdf",
 "size_bytes": 19652,
 "language": "ru",
 "page_count": 4,
 "fragment_count": 4,
 "degraded": false,
 "progress": null,
 "warnings": [],
 "error_code": null,
 "retrying": false,
 "original_available": true,
 "created_at": "2026-12-12T10:59:06.772097Z",
 "finished_at": "2026-12-12T11:00:00.359893Z"
}
```

Worker log for that material. The index step took 52.4 s because the container downloaded the e5 model into the `daris_model_cache` volume on first use. The `httpx` lines are that download, logged as `external log event` by the allowlist formatter.

```
$ docker compose logs --no-color --tail 50 worker
…
worker-1  | {"ts":"2026-12-12T10:59:07.919027+00:00","level":"INFO","logger":"daris.materials","message":"material claimed","request_id":"-","attempt":1,"event":"material_claimed","material_id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564"}
worker-1  | {"ts":"2026-12-12T10:59:07.953675+00:00","level":"INFO","logger":"daris.materials","message":"material step completed","request_id":"-","duration_ms":25.12,"attempt":1,"step":"probe","event":"material_step_completed","material_id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564"}
worker-1  | {"ts":"2026-12-12T10:59:07.971675+00:00","level":"INFO","logger":"daris.materials","message":"material step completed","request_id":"-","duration_ms":16.82,"attempt":1,"step":"extract","event":"material_step_completed","material_id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564"}
worker-1  | {"ts":"2026-12-12T10:59:09.783164+00:00","level":"INFO","logger":"httpx","message":"external log event","request_id":"-"}
worker-1  | {"ts":"2026-12-12T10:59:09.992494+00:00","level":"INFO","logger":"httpx","message":"external log event","request_id":"-"}
worker-1  | Warning: You are sending unauthenticated requests to the HF Hub. Please set a HF_TOKEN to enable higher rate limits and faster downloads.
worker-1  | {"ts":"2026-12-12T10:59:09.993857+00:00","level":"WARNING","logger":"huggingface_hub.utils._http","message":"external log event","request_id":"-"}
worker-1  | {"ts":"2026-12-12T10:59:10.304156+00:00","level":"INFO","logger":"httpx","message":"external log event","request_id":"-"}
worker-1  | {"ts":"2026-12-12T10:59:13.825554+00:00","level":"INFO","logger":"httpx","message":"external log event","request_id":"-"}
worker-1  | {"ts":"2026-12-12T11:00:00.356400+00:00","level":"INFO","logger":"daris.materials","message":"material step completed","request_id":"-","duration_ms":52383.15,"attempt":1,"step":"index","event":"material_step_completed","material_id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564"}
worker-1  | {"ts":"2026-12-12T11:00:00.360715+00:00","level":"INFO","logger":"daris.materials","message":"material step completed","request_id":"-","duration_ms":1.61,"attempt":1,"step":"finalize","event":"material_step_completed","material_id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564"}
worker-1  | {"ts":"2026-12-12T11:00:00.361513+00:00","level":"INFO","logger":"daris.materials","message":"material completed","request_id":"-","duration_ms":52441.59,"attempt":1,"step":"finalize","event":"material_completed","material_id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564"}
```

The list endpoint, the shared originals volume and a search for the file name in the logs. The list result was printed by a Python one-liner as `worker`, count and statuses:

```
$ curl -s -H @<auth header> http://localhost:8000/api/v1/lectures/87cd8d63-b2a3-4e6d-8f25-802644124070/materials  (fields: worker, count, status)
worker= ok materials= 1 ['completed']
$ docker compose exec -T worker sh -c 'stat -c %a /var/lib/daris/materials; ls -l /var/lib/daris/materials'
700
total 20
-rw------- 1 daris daris 19652 Dec 12 10:59 4fa1551d-1362-48d6-8793-fbe963f1eff0.bin
$ docker compose logs --no-color api worker | grep -c lecture-ru-kk-en
0
```

Delete:

```
$ curl -s -o /dev/null -w 'http=%{http_code}\n' -X DELETE -H @<auth header> http://localhost:8000/api/v1/materials/ac979e9b-9f61-44e4-bc23-24ec2f20d564
http=204
$ curl -s -w '\nhttp=%{http_code}\n' -H @<auth header> http://localhost:8000/api/v1/materials/ac979e9b-9f61-44e4-bc23-24ec2f20d564
{"error":{"code":"NOT_FOUND","message":"Material not found.","request_id":"1ed6deae-87db-4157-a292-6b8d8c18fac5"}}
http=404
$ docker compose exec -T worker ls -l /var/lib/daris/materials
total 0
$ docker compose logs --no-color --tail 20 api | grep material_deleted
api-1  | {"ts":"2026-12-12T11:00:29.408809+00:00","level":"INFO","logger":"daris.materials","message":"material deleted","request_id":"d21febc7-ea39-43cf-bddc-8291971f7347","material_id":"ac979e9b-9f61-44e4-bc23-24ec2f20d564","event":"material_deleted"}
```

The verification lecture `87cd8d63-b2a3-4e6d-8f25-802644124070` ("Materials pipeline verification (PDF upload check)", course "Applied Physics") **was left in place**. The API has no delete endpoint for non-demo lectures. Its only material was deleted.

**5. Graceful stop and restart.**

```
$ /usr/bin/time -p docker compose stop worker
 Container daris-ai-worker-1 Stopping 
 Container daris-ai-worker-1 Stopped 
real 1.31
user 0.05
sys 0.06
exit=0
$ docker inspect -f '{{.State.ExitCode}} {{.State.Status}} {{.State.FinishedAt}}' daris-ai-worker-1
0 exited 2026-12-12T11:00:43.89717967Z
$ docker compose logs --no-color --tail 5 worker
…
worker-1  | {"ts":"2026-12-12T11:00:43.099245+00:00","level":"INFO","logger":"daris.materials","message":"material worker stopped","request_id":"-","event":"worker_stopped"}
```

With the worker stopped, a script polled `/api/v1/status` every 2 s. The Materials worker component turned unavailable once the 45 s heartbeat key expired:

```
t=  0.1s Materials worker: available (None)
t= 34.6s Materials worker: unavailable (No worker heartbeat; uploaded files wait until a worker starts.)
final t=34.6s status=unavailable
```

```
$ docker compose start worker
 Container daris-ai-redis-1 Waiting 
 Container daris-ai-db-1 Waiting 
 Container daris-ai-redis-1 Healthy 
 Container daris-ai-db-1 Healthy 
 Container daris-ai-migrate-1 Starting 
 Container daris-ai-migrate-1 Started 
 Container daris-ai-migrate-1 Waiting 
 Container daris-ai-migrate-1 Exited 
 Container daris-ai-worker-1 Starting 
 Container daris-ai-worker-1 Started 
exit=0
$ docker compose logs --no-color --timestamps migrate
migrate-1  | 2026-12-12T09:59:38.944410340Z INFO:app.migrations:Applying migration 400_materials_pipeline
migrate-1  | 2026-12-12T09:59:38.998715590Z Applied migrations: 400_materials_pipeline
migrate-1  | 2026-12-12T11:01:37.823280792Z Database schema is up to date.
```

`docker compose start worker` also started the existing one-shot `migrate` container, because `worker` depends on `migrate: service_completed_successfully`. This was a side effect of the prescribed command, not intended. That container, still on the owner's image from 14:58, ran once at 11:01:37Z, found nothing to apply and exited 0 (`docker inspect`: `exit=0`). The 09:59 lines are the owner's earlier run. The worker came back:

```
t=  0.0s Materials worker: available (None)
final t=0.0s status=available
$ docker compose logs --no-color --tail 3 worker
worker-1  | {"ts":"2026-12-12T11:00:43.099245+00:00","level":"INFO","logger":"daris.materials","message":"material worker stopped","request_id":"-","event":"worker_stopped"}
worker-1  | {"ts":"2026-12-12T11:01:38.682815+00:00","level":"INFO","logger":"daris.materials","message":"material worker started","request_id":"-","event":"worker_started"}
worker-1  | {"ts":"2026-12-12T11:01:38.686227+00:00","level":"INFO","logger":"daris.materials","message":"materials purged","request_id":"-","event":"materials_purged"}
```

`docker compose ps` afterwards showed `api` (healthy), `worker`, `web`, `db` and `redis` up. Two further checks:

```
$ docker compose exec -T worker id
uid=1001(daris) gid=1001(daris) groups=1001(daris)
$ docker inspect -f 'StopTimeout={{.Config.StopTimeout}} StopSignal={{.Config.StopSignal}} Healthcheck={{json .Config.Healthcheck}}' daris-ai-worker-1
StopTimeout=<nil> StopSignal= Healthcheck={"Test":["NONE"],"Interval":20000000000,"Timeout":5000000000,"StartPeriod":20000000000,"Retries":5}
$ grep -n stop_grace_period docker-compose.yml
exit=1
```

**6. What the containers prove:**

- The Dockerfile builds on `python:3.12-slim` with the pipeline's dependencies.
- The Compose `worker` service runs `python -m app.worker` as the non-root user `daris`. It connects to PostgreSQL and Redis, runs the retention sweep at start and keeps the `/status` component in step with its heartbeat. Its healthcheck is disabled, so it is never reported unhealthy.
- A real PDF uploaded to the API container was claimed and processed by the separate worker container: 4 pages, 4 fragments, embeddings stored (`degraded: false`), no warnings. This took 53.6 s from upload to `finished_at`, including the first model download.
- The `daris_materials` volume is shared. The API wrote the original as `{uuid}.bin` with mode `0600` in a `0700` directory, the worker read it, and the API's DELETE removed it.
- The uploaded file name did not appear in the API or worker logs.
- SIGTERM ends the idle worker with exit code 0 and a `worker_stopped` event in 1.31 s.

**What the containers do not prove:**

- A stop with an attempt in flight was not exercised. The worker service sets no `stop_grace_period`, so Docker's default 10 s stop timeout applies, which is shorter than `MATERIALS_SHUTDOWN_GRACE_SECONDS` (60). Under Compose, a running attempt would therefore be killed after 10 s and resumed after its lease expires, rather than finished.
- No Replay turn ran through the containers: no LLM provider is configured here (`axiom_llm_provider: disabled`).
- Fragment removal after DELETE was not inspected in the database.
- Multiple worker replicas and embedded mode were not run in containers.
- Retention periods were not observed in real time.

### Scale test (Task 17)

- Task 17 run (recorded when that task was implemented; that output is not in the repository): `SCALE_WALL_TIME` 0.032 s for retrieval over 1,500 transcript and 600 document fragments at the default cap, against a guard of < 2.0 s. An earlier run gave 0.045 s.
- This session:

```
$ pytest -q -s tests/integration/test_retrieval_documents.py::test_scale_1500_transcript_and_600_document_fragments_are_all_visible
SCALE_WALL_TIME 0.027
.
=============================== warnings summary ===============================
…
1 passed, 1 warning in 0.47s
exit=0
```

### Process note: Task 13's RED run was retroactive

Task 13 of the part-1 plan (materials HTTP endpoints, embedded worker, CORS `DELETE`) was implemented before its tests were run, so that task had no failing (RED) run of its own. Rather than redo the task, its tests were run afterwards against the code from before it, which still shows that they detect the missing behaviour. In a temporary worktree, the committed Task 13 tests (commit `6f807c8`) ran against the pre-task code `ebb92eb` with `python -m pytest -q tests/integration/test_materials_api.py tests/unit/test_cors.py -rf --tb=line`. The result line was `8 failed, 5 passed, 1 warning in 0.91s`.

- The 8 failures had the expected causes. The materials routes did not exist (`404 NOT_FOUND`, `KeyError: 'id'`), `AppContext` had no `materials_worker`, and the CORS `DELETE` preflight answered 400.
- The 5 passes were the pre-existing CORS tests plus the `PATCH` and foreign-origin tests, which hold before and after the change.
- The full output was kept in a local working folder that is not part of the repository. The code review of Task 13 confirmed that these were the failures the task's instructions predicted.

### Verified here

- Backend: Ruff and mypy clean, **374 tests passed** on real PostgreSQL 16/pgvector and Redis 7.
- Frontend: ESLint and TypeScript clean, **274 tests passed**, production build passed.
- Contracts: regenerating at HEAD `fd3253d` changes nothing.
- Mutation checks:
  - Checks 2, 3 and 4 fail the predicted tests.
  - Check 1 fails the takeover test in its semantic form (1b), but not the delete-during-processing test: a deleted row fails the `WHERE id = $1` match with or without the fence condition, so that test cannot see this mutation.
- Real e5 retrieval:
  - PDF paraphrase Recall@4 is 1.0 for dense (MRR 0.9) and hybrid (MRR 0.7083), against 0.0 for lexical.
  - The transcript benchmark reproduced exactly.
- The Dockerfile builds, and the Compose `api` and `worker` services run the new code.
- A real PDF went from upload to `completed` through the containers. Upload, poll, list, delete and the shared volume all behaved as designed, and the file name stayed out of the logs.
- The worker exits on SIGTERM with code 0, and the `/status` worker component follows its heartbeat.
- Scale test: 0.027 s this session (0.032 s in Task 17), against a guard of 2.0 s.

### Not verified here

- **PDFs beyond the LibreOffice fixtures (risk R1 in `docs/architecture/MATERIALS_PIPELINE.md` §15).** No real RU/KK lecture PDFs or other producers were tested; only the four LibreOffice-generated fixtures were used.
- **Playwright end-to-end:** not run.
- **Prometheus scraping of the external worker process (F8):** not scraped in Stage 2, by design; not run.
- **Compose stop with an attempt in flight:** not run (see E.6); the 10 s default stop timeout is shorter than the 60 s grace.
- **Page-cited Replay turn through the containers:** not run, because no LLM provider is configured. It is covered with a fake LLM by `test_pdf_flow_upload_to_cited_replay_turn` and `test_replay_turn_cites_a_pdf_page`.
- **Fragment removal, replicas and embedded mode in containers:** not run. They are covered by `test_delete_removes_row_fragments_and_original`, `test_two_workers_never_process_the_same_material` and `test_embedded_mode_processes_without_manual_driving`.
- **Retention in real time (24 h / 168 h):** not observed; covered by tests with backdated timestamps.
- **Remote CI:** not run; nothing was pushed.
- **Known gap, not a verification item:** the allowlisted `material_submitted` log event is never emitted.

### Final review fixes — 13 December 2026

A review of the whole branch found two important issues and a few smaller ones. Each fix below was written test first: the new test failed on the old code, then passed. Run on 13 December 2026 (Asia/Qyzylorda, UTC+05:00) with the same environment as above. The working tree again carried the owner's uncommitted version bump; A and the Docker images (C) include it, B ran on a clean checkout of HEAD.

**Fixes:**

- `bd3563f` fix(backend): insert indexed fragments in batches. `Indexer.replace` inserted every fragment in one `executemany`, a single command under the pool's 10 s command timeout, into the HNSW-indexed `transcript_segments` table. Fragments are now inserted 500 rows per command inside the same transaction, after the fence and the delete, so the swap stays all-or-nothing. The new test `test_replace_indexes_a_large_material_within_the_statement_timeout` indexes 6,000 drafts of about 900 characters with the fake embedder under the default pool. On the old code it failed in `connection.executemany` with `TimeoutError` (`1 failed, 8 deselected in 11.45s`). At 5,000 drafts the old code sat at the limit on this machine: in a measurement script against a fresh test database, one run took 10.79 s in total and passed, the next timed out. The test therefore uses 6,000 to keep a margin. Its duration after the fix: 12.61 s and 14.07 s run alone, 17.43 s in the full suite below. A test that proves this timeout has to do more than 10 s of database work, so it cannot be much faster.
- `9111a77` fix(backend): honour the shutdown grace in Compose and stop claiming after stop. The Compose `worker` service sets `stop_grace_period: 75s`, longer than `MATERIALS_SHUTDOWN_GRACE_SECONDS` (60), so Docker no longer kills the worker 10 s into a stop. `MaterialWorker.run_once` takes the run's stop event and does not call `Claim.acquire` once it is set; it returns False and the material stays unclaimed (`attempts` 0, `locked_by` NULL).
- `6360aa5` fix(backend): log material_submitted. `Materials.submit` logs the event with only `material_id` after a successful persist. Every accepted upload logs it, a resubmit of the same bytes (`created=False`) too, so the resubmit that re-arms a failed material is visible. A rejected upload logs nothing.
- `adb39d4` fix(backend): scope the Replay recap retrieval to transcripts. Replay start uses only the temporal window, so it now requests `scope="transcript"` and no longer loads document text.
- `caaf5d9` fix(frontend): label citations as lecture sources. The GapCards quote heading is "Quote from lecture sources" / "Цитата из источников лекции" / "Дәріс дереккөздерінен дәйексөз", and the English Replay citations summary is "Source quotes ({count})". The Russian and Kazakh Replay summaries already said lecture quotes and are unchanged.
- `af1b2cf` docs: document the local worker and record the final review fixes. README local-development step for the worker; process shorthand above replaced with its reasoning; `MATERIALS_PIPELINE.md` §15 gains R15 (quote escaping) and R16 (strict parse of turn citations) as open items for S4.

This closes two items recorded above: the missing `stop_grace_period` (E.6, "Not verified here") and the "Known gap" `material_submitted`. A stop with an attempt in flight is still not exercised.

**A. Full gate** at `af1b2cf`. Backend, from `backend/`:

```
$ ruff check app tests evals
All checks passed!
exit=0
$ mypy app
Success: no issues found in 101 source files
exit=0
$ pytest -q --durations=5
........................................................................ [ 18%]
…
...................                                                      [100%]
=============================== warnings summary ===============================
…
============================= slowest 5 durations ==============================
17.43s call     tests/integration/test_materials_indexer.py::test_replace_indexes_a_large_material_within_the_statement_timeout
7.10s call     tests/integration/test_clustering.py::test_three_participants_form_and_persist_a_cluster
2.94s call     tests/integration/test_materials_processor.py::test_progress_keeps_a_slow_step_alive[progress]
2.94s call     tests/integration/test_materials_processor.py::test_progress_keeps_a_slow_step_alive[put_checkpoint]
2.16s call     tests/integration/test_materials_api.py::test_embedded_mode_processes_without_manual_driving
379 passed, 1 warning in 55.26s
exit=0
```

Frontend, from `frontend/`:

```
$ pnpm lint
$ eslint .
exit=0
$ pnpm typecheck
$ tsc --noEmit
exit=0
$ pnpm test
$ vitest run
…
 Test Files  32 passed (32)
      Tests  276 passed (276)
   Start at  22:03:12
   Duration  7.82s (environment 42%, tests 32%, setup 14%, import 9%, transform 3%, worker 1%)
…
exit=0
$ pnpm build
$ next build
▲ Next.js 16.4.6 (Turbopack)
…
✓ Compiled successfully in 295ms
  Running TypeScript ...
  Finished TypeScript in 1310ms ...
…
✓ Generating static pages using 7 workers (12/12) in 191ms
  Finalizing page optimization ...
…
exit=0
```

Backend tests went from 374 to 379 (indexer, worker stop, Compose stop grace, `material_submitted`, Replay scope). Vitest went from 274 to 276 (Replay citations summary, dictionary labels; the GapCards reveal test gained an assertion).

**B. Contract drift**, in a temporary detached worktree of HEAD:

```
$ git worktree add --detach <scratch>/drift-head HEAD
Preparing worktree (detached HEAD af1b2cf)
HEAD is now at af1b2cf docs: document the local worker and record the final review fixes
exit=0
$ git rev-parse HEAD
af1b2cf183cdf93fa4a527ae38e5636a79272497
$ ~/.venvs/darisai-312/bin/python -I scripts/export_schemas.py
Exported OpenAPI, WebSocket schema and fixtures.
exit=0
$ <main worktree>/frontend/node_modules/.bin/openapi-typescript docs/contracts/openapi.json -o frontend/src/lib/api/types.gen.ts
✨ openapi-typescript 7.13.0
🚀 docs/contracts/openapi.json → frontend/src/lib/api/types.gen.ts [93.9ms]
exit=0
$ git status --porcelain
exit=0
$ git diff --exit-code
exit=0
$ git worktree remove <scratch>/drift-head
exit=0
```

**C. Docker**, from the repository root. Only `api` and `worker` were built and recreated; `db`, `redis`, `migrate` and `web` were not touched. Both were left running.

```
$ docker compose build api worker
…
 Image daris-ai-worker Built 
 Image daris-ai-api Built 
exit=0
$ docker compose up -d --no-deps api worker
 Container daris-ai-worker-1 Recreate 
 Container daris-ai-api-1 Recreate 
 Container daris-ai-worker-1 Recreated 
 Container daris-ai-api-1 Recreated 
 Container daris-ai-worker-1 Starting 
 Container daris-ai-api-1 Starting 
 Container daris-ai-worker-1 Started 
 Container daris-ai-api-1 Started 
exit=0
$ docker inspect -f '{{.Config.StopTimeout}}' daris-ai-worker-1
75
exit=0
$ docker compose ps
NAME                IMAGE                    COMMAND                  SERVICE   CREATED         STATUS                    PORTS
daris-ai-api-1      daris-ai-api             "uvicorn app.main:ap…"   api       8 seconds ago   Up 6 seconds (healthy)    0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp
daris-ai-db-1       pgvector/pgvector:pg16   "docker-entrypoint.s…"   db        2 weeks ago     Up 26 minutes (healthy)   0.0.0.0:5433->5432/tcp, [::]:5433->5432/tcp
daris-ai-redis-1    redis:7-alpine           "docker-entrypoint.s…"   redis     4 days ago      Up 26 minutes (healthy)   0.0.0.0:6380->6379/tcp, [::]:6380->6379/tcp
daris-ai-web-1      daris-ai-web             "docker-entrypoint.s…"   web       31 hours ago    Up 26 minutes             0.0.0.0:3000->3000/tcp, [::]:3000->3000/tcp
daris-ai-worker-1   daris-ai-worker          "python -m app.worker"   worker    8 seconds ago   Up 7 seconds              8000/tcp
exit=0
$ docker compose logs --tail 20 worker
worker-1  | {"ts":"2026-12-13T17:03:47.175127+00:00","level":"INFO","logger":"daris.materials","message":"material worker started","request_id":"-","event":"worker_started"}
worker-1  | {"ts":"2026-12-13T17:03:47.189410+00:00","level":"INFO","logger":"daris.materials","message":"materials purged","request_id":"-","event":"materials_purged"}
exit=0
```

`StopTimeout` 75 is the `stop_grace_period` in seconds. A `docker compose stop` with an attempt in flight was not run.

## History rewrite of `feat/materials-pipeline` (13 December 2026)

Two changes were made at the owner's request, before the branch was merged anywhere.

1. The first 11 commits of this branch (9–10 December: the Stage 1 UI/UX cleanup, the Stage 1.5 frontend refactoring, and the Stage 2 design and plan) named a tool account as author and committer, and each ended with two non-standard trailer lines. They now name the repository owner as author and committer, and the trailers are gone. Four lines of the part-1 plan named another machine's paths and those trailers. They were replaced in the commit that added the plan. `feat/stage-1-ui-ux` and `refactor/frontend-hooks` were moved to their rewritten tips.
2. Seven part-1 tasks (6, 7, 8, 14, 15, 21 and 22) had follow-up commits from their task reviews. Each follow-up was folded into its task's commit, so each task is one commit. Each folded commit has the tree of the last commit it replaces, and its message names what the follow-up changed. The intermediate Task 14 state, whose rate-limit test failed until the next commit, no longer exists as a commit. The seven commits of the final-review fix wave stay separate.

Dates, subjects and the code are unchanged. Only the four plan lines differ:

```text
$ git diff --stat 943849c 45038b8
 docs/plans/2026-12-10-materials-pipeline-part-1-pdf.md | 8 ++++----
 1 file changed, 4 insertions(+), 4 deletions(-)
$ git rev-list --count e87c5f7..943849c
48
$ git rev-list --count e87c5f7..45038b8
40
```

The entries above keep the hashes their commands printed. Their equivalents now:

| Cited above | Now |
|---|---|
| `ebb92eb` | `8d7b1bb` |
| `6f807c8` | `b6e5b06` |
| `fd3253d` | `fe5cc58` (folded into the Task 21 commit) |
| `bd3563f` | `162b87e` |
| `9111a77` | `201ea6f` |
| `6360aa5` | `3e8707d` |
| `adb39d4` | `ec791ae` |
| `caaf5d9` | `32872f7` |
| `af1b2cf` | `fb622e9` |
| `943849c` | `45038b8` |

## Frontend redesign «Лента лекции» (branch `feat/frontend-redesign`, 14 December 2026)

Plan: `docs/plans/2026-12-14-frontend-redesign.md`. Presentation only: no API, session, token or storage logic changed.

- One white header for every screen (`components/app-header.tsx`): public, professor (with an account menu) and minimal variants.
- New pages `/courses` and `/courses/[courseId]`; «История курса» (`/cohort/[courseId]`) shares their tabs.
- Lectures, live, results, recommendations and AI-permission screens use breadcrumbs and lecture tabs.
- The results bar chart became a line chart. Moments to explain are shown as rose bands, with a keyboard tooltip and a table view.
- The student screen shows the student's marks as time pills. The words of the round button moved below it.
- Copy no longer says «анонимно» and no longer uses the internal names Signal, Ripple, BriefNext, Replay, Handoff or GapCards (EN/RU/KK).
- The e2e specs were updated for the dialog «Новая лекция» and the shared mobile menu. They were not run (they need the full stack).

```text
$ cd frontend && pnpm lint
$ eslint .
exit=0
$ pnpm typecheck
$ tsc --noEmit
exit=0
$ pnpm test
 Test Files  34 passed (34)
      Tests  293 passed (293)
exit=0
$ pnpm build
✓ Compiled successfully in 3.2s
exit=0
```

Visual check: `next dev` on port 3001 in the built-in browser. The landing, login and privacy pages and the mobile menu were checked in EN, RU and KK, light and dark, down to 320 px. The privacy manifest could not load there because of CORS. The API's CORS list allows only port 3000, so the professor pages were checked with synthetic data, served from a `fetch` stub in the browser tab.

## Student materials and review pages from the approved mockups (18 December 2026)

Mockups: the design canvas Ram approved in the project thread. API change is additive: `POST /api/v1/replay/excerpts` (Replay token only) returns, for each marked offset, the transcript text before, at and after it. Contracts regenerated.

- My materials: date and time per lecture, «N моментов» with an «X из N разобрано» bar, review status with its deadline, one action per row plus a ⋯ menu, filters and search, a new delete dialog.
- Lecture pages share one header: breadcrumbs, title, course · date · review status, tabs with counts.
- Review tab: each marked moment shows what was said there, the hit phrase highlighted; select all / clear all; a side panel with the count and «Начать разбор».
- Lecture ended: marked count, review deadline with time left, one button «Разобрать мои моменты». When the lecture ends on screen, the signal button turns into the panel's check (none under reduced motion).
- Cards: a flashcard deck (rotateX flip, slide-in paging, «Ещё повторю» / «Знаю» with counters, shuffle, arrow keys and Space) and the whole set as small cards, on the lecture tab and on All cards. Replaces the list view (`card-list.tsx`).

```text
$ cd backend && ruff check app tests
All checks passed!
$ mypy app
Success: no issues found
$ pytest -q
402 passed, 1 warning in 49.03s
$ cd ../frontend && pnpm lint && pnpm typecheck
exit=0
$ pnpm test
 Test Files  50 passed (50)
      Tests  404 passed (404)
$ pnpm build
exit=0
$ E2E_BASE_URL=http://127.0.0.1:3100 pnpm exec playwright test e2e/accessibility.spec.ts
  8 passed
```

The full e2e workflow spec was updated for the new ended panel but not run (it needs the full stack). Axe was also run by hand on /materials (with the menu and the dialog), /replay, the lecture's cards (turned over) and the ended screen, light and dark: no violations. The ending animation was checked frame by frame against a stubbed WebSocket.

## Delete finished lectures; materials table columns (18 December 2026)

API changes are additive: `DELETE /api/v1/lectures/{id}` (owner only, `ended` lectures only, 409 otherwise) and the public `GET /api/v1/student/lectures/{id}/availability` (one lecture per request, no token, rate limited). No migration: dependent rows cascade. Contracts regenerated.

- Professor: a ⋯ menu with «Delete lecture» and a confirmation dialog, on the home list and the course page, for ended lectures only.
- Student devices erase a deleted lecture the next time they open My materials, All cards, or that lecture's review or materials page while online — not instantly. Only an explicit `available: false` erases anything.
- My materials table: column widths rebalanced and the «reviewed» / «until» lines wrap inside their cells (they spilled at 1024 px, and in Kazakh at every width).


## Lecture groups, review closing time and group choice at join (18 December 2026)

Mockups: the professor and student canvases Ram approved in the project thread. API change is additive (contracts regenerated):

- `GET/POST /api/v1/groups`, `PUT /api/v1/lectures/{id}/groups` (scheduled lectures only, else 409 `GROUPS_LOCKED`).
- `POST /api/v1/lectures` takes `group_ids` and `replay_closes_at`. Lectures, the join preview and summaries carry `groups`.
- `POST /api/v1/join` takes `group_id`. With several groups and none given it answers 422 `GROUP_REQUIRED`.
- Migration `600_lecture_groups.sql` adds `class_groups` (professor-owned label only), `lecture_groups` (per-group aggregate counts) and `lectures.replay_closes_at`. Both tables are in the privacy allowlist with their purpose. A group is a label, never a member list. Per-group counts are aggregates and are hidden below 3 participants.

Frontend:

- Lecture list: a Group column, a group filter, and a Groups panel with lecture counts and "add group".
- New lecture: several groups per lecture (the course's last groups preselected), and the review window. The window is 1 day, 3 days, a week or custom: a month calendar, a time field and 12:00 / 18:00 / 23:59.
- Lecture before the start: pick the groups (fixed after the start). The join panel has code tiles, a copy button as wide as the code, the link and "Show on screen".
- Join: one card with the lecture on a berry op-art panel (left on a desktop, on top on a phone) and the choice beside it. With several groups the student picks one, then confirms with a 5-second ring and Cancel. The lecture then opens on the existing `/s/{id}` signal screen. The op-art rings are one shared component, `components/ui/op-art.tsx`.
- Student lecture screen: quiet op-art rings behind the signal button while the lecture runs and after it ends (static under reduced motion). "Lecture ended" sits as a pill under the course name.

```text
$ cd backend && ruff check app tests
All checks passed!
$ mypy app
Success: no issues found in 101 source files
$ pytest -q            # throwaway pgvector/pg16 container on :55432
409 passed, 1 warning in 57.20s
$ cd ../frontend && pnpm lint && pnpm typecheck
(no errors)
$ pnpm test
 Test Files  52 passed (52)
      Tests  422 passed (422)
$ pnpm build
(succeeded)
```

On the rebuilt Compose stack (Playwright, scratch scripts): no cell or header of the materials table overflows at 1024, 1280 and 1440 px in EN, RU and KK; a student joined a lecture, the professor ended and deleted it, and the student's next visit dropped the row and showed the notice. The committed e2e specs were not run.

Final widths differ from the plan (lecture 23 %, cards 10 % with tighter padding, not 25 % / 8 %): with 8 % the Kazakh «Карточкалар» header ran into «Талдау». The availability limit is 300 requests per minute per IP, so a whole class behind one NAT can hit it; devices then keep their data and ask again on the next visit.

Commits: `1354c98` (API), `619e7a4` (professor UI), `4fdce96` (student pruning), `f598c45` (table).


$ pytest -q
409 passed, 1 warning in 50.70s
$ cd ../frontend && pnpm lint && pnpm typecheck
exit=0
$ pnpm test
 Test Files  50 passed (50)
      Tests  417 passed (417)
$ pnpm build
exit=0
```

Visual check: API (uvicorn, a throwaway database) and `next start` on port 3000, driven with Playwright. Covered: the RU lecture list, the new-lecture dialog with the custom calendar, the scheduled lecture, and the join, confirm and wait screens on a phone. Also the live and ended student screens, in light and dark, on a phone and a desktop. E2E specs were not run.

## Lecture groups merged with lecture deletion (18 December 2026, `feat/design-polish`)

The four commits from the groups branch were cherry-picked onto the lecture deletion work (conflicts: the lectures router, the home screen, this log; contracts regenerated). Adjustments made while merging:

- Deleting a lecture lowers the lecture count in the Groups panel; the group itself stays.
- The course page passes its lectures to the new-lecture dialog, so the last groups are preselected there too.
- The home sidebar moves below the lecture list under 1280 px: with the group column and the ⋯ menu the table spilled out of its panel (25 px in RU, 100 px in KK at 1024 px).

```text
ruff: All checks passed!   mypy: no issues found in 102 source files
pytest -q: 417 passed
pnpm lint, typecheck: clean   pnpm test: 437 passed   pnpm build: ran in the Docker image
```

On the rebuilt Compose stack (migration 600 applied): a two-group lecture, group choice and confirmation on a phone viewport, the signal screen, deletion and pruning. Per-group results are returned by the summary API but no screen shows them yet.

## CyberKórme backend completion (18–19 December 2026)

**Branch:** `feat/cyberkorme-backend-completion`, created from `origin/main`
`26ce770`. **Implementation commit:** `31e6eef`; **final verification report
commit:** `a7437a8`. Full evidence and blockers are in
`docs/reports/CYBERKORME_FINAL_VERIFICATION.md`.

Delivered in the branch: demo `session_epoch` + expiry + Redis/socket reset
isolation; enforced `replay_closes_at`; truthful `live/template` source labels
with labelled deterministic fallback; citation/groundedness separation and
HTML-escaped quote canonicalization; layered `evals.adversarial`; request-body
and WS admission caps; PDF cumulative caps; production Compose + Caddy +
provisioning + backup/restore/rollback docs; two-cycle judge demo; and focused
regression tests.

```text
ruff check app evals tests: All checks passed
mypy app: no issues in 105 source files
pytest tests/unit -q: 222 passed, 1 skipped (Windows POSIX-mode assertion)
pytest -q: 431 passed, 2 skipped in 195.40 s (PYTEST_EXIT=0)
  skipped: POSIX file modes on Windows; 6,000-fragment wall-clock index test on Windows
pnpm lint, pnpm typecheck: passed; pnpm test: 437 passed / 52 files; pnpm build: passed
Playwright E2E against local production HTTPS/WSS: 19 passed, 3 failed (14.7 min)
  failed: landing-design.spec.ts (kk dark 320px; hero title html[lang])
          workflow.spec.ts (fresh account has no "New lecture" before a course)
adversarial: 46/46 executed in 9.23 s
  deterministic 35/35; mock provider 6/6; end-to-end API 5/5
  real DeepSeek: blocked, 0 samples (no API key in environment)
production Compose: images built; api/worker/db/redis/web/caddy/backup healthy
  HTTPS /ready=200; /api/v1/status=ok production, embedding + worker available
  only Caddy publishes host ports; dev .env could not override PROD_* config
two-cycle demo (local production stack, 40 synthetic students/cycle, 40 s):
  80/80 joined; 80 accepted signals; 42 Ripple updates per cycle; wall 81.28 s
  BriefNext/Handoff/Replay template; reset scheduled; 40 transcript kept each cycle
  previous-cycle Replay token rejected HTTP 401 on cycle 2
backup: 220,121-byte custom dump, checksum OK; restore into daris_restore = restore_ok
  restored 1 professor, 9 migrations, pgvector 1.0.0
gitleaks dir on clean tracked clone: no leaks found (Git-history mode errored on Windows;
  CI/Linux full-history job still required)
```

**Blocked / not claimed:** real DeepSeek adversarial/generation verification
and live prebaked captures (no key in this environment); Groq STT (no
credentials); actual VPS deployment, DNS, firewall and off-host encrypted
backup (owner approval/access required). Frontend E2E has the three failures
above; 19 browser tests passed. No absolute injection or zero-hallucination
claim is made.

## 2026-12-19 · Engineering and product verification

- Realtime fencing and atomic registration in `e5de900`. AI evidence validation in `5205b7f`. Restore and proxy privacy in `9678ab9`.
- Browser coverage in `d5af33d`, signal and language regressions in `4facc72`, synthetic gallery in `306d8cd`, and revised prompt and live exit status in `fc6c980`.
- Backend 445 passed and two skipped. Frontend 437 passed. Playwright 24 passed. Ruff, mypy, ESLint, TypeScript, production build, contracts and checksum-verified database restoration passed locally.
- Adversarial checks passed 46/46 without a live provider. The p4.0 live suite passed 5/11. A single p4.1 application turn passed. The remaining live coverage blocks publication of this branch.
- [Verification, evidence and limitations](reports/SPRINT.md)

## 2026-12-19 · Release verification

AI 98739db728e0982092ac518a83c78ab9cc4457f1 and showcase d0edd9e2205c9f99d62959bf43b1219ca84d4312. [Results and limits](reports/SPRINT.md) cover pytest 449 passed, two skipped, Vitest 437, Playwright 24, live 11/11, 30 clients, restore, contracts and local HTTPS/WSS. No production rollout.

## 2026-12-20 — New logo

Replaced the "ä" mark with the supplied symbol and lockup (`brand/source/`). `frontend/scripts/build-brand-assets.mjs` now derives the site logos (light and dark), favicons, PWA and Apple icons and `brand/` files; it replaces `scripts/build_brand_assets.py` and `scripts/generate_icons.py`. Service-worker cache is v9. README hero and diagrams were re-rendered (the diagram script now loads local fonts and images). The social preview has the logo replaced in place.

Verified in `frontend/`: `pnpm lint`, `pnpm typecheck`, `pnpm test` (52 files, 437 tests), `pnpm build`; `/privacy` header checked at 1280, 390 and 340 px in both themes. Not run: E2E and backend checks (no backend change). Still showing the old mark: app screenshots under `brand/readme/`, which need a recapture from a running stack.

## 2026-12-20 — Navigation and page skeleton

Addresses now follow the breadcrumbs: `/lectures`, `/lectures/[id]/{live,present,results,recommendations}` (`/lectures/[id]` picks the tab), `/courses/[id]/memory`, `/materials/[id]/{review,cards}`, and a new `/groups` page inside the Courses section. Old addresses redirect (307, `next.config.ts`). The lectures page keeps only lectures; course creation lives in Courses. One `Tabs` component with a visible reason for locked tabs; one `PageHeader` position for tabs. "Course memory" is now "Hard topics". The logo leads a signed-in lecturer to their lectures. Service-worker cache is v10.

Verified: `pnpm lint`, `pnpm typecheck`, `pnpm test` (54 files, 444 tests), `pnpm build`; `pnpm e2e` 24/24 against the local Docker stack; redirects checked with curl. E2E was rerun after the last layout change. Not run: backend checks (no backend change). Not done: a shared `layout.tsx` for `/lectures/[id]`.

Follow-up the same day: the groups panel takes the full width; the projector screen (`/lectures/[id]/present`) is dark only and leaves the app theme alone; the "Enter code" header button was removed; every "Lecture code" is drawn as soft-cornered tiles (`components/ui/code-tiles.tsx`, replacing `join-code.tsx`). Verified: lint, types, 443 unit tests, e2e 25/25 on the local stack (one of the 25 is a header test added to the working tree separately).
