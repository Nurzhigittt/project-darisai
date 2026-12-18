<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/readme/hero-dark.png">
  <img src="brand/readme/hero-light.png" alt="DärisAI — Make understanding visible. A quiet classroom signal layer with a live professor room and a student Signal screen." width="100%">
</picture>

**English** · [Русский](README.ru.md) · [Қазақша](README.kk.md)

**Local-first intelligence. Human-centered education.**

[Product](#product) · [Capabilities](#capabilities) · [Architecture](#architecture) · [Evidence](#evidence) · [CyberKórme](#cyberkorme) · [Run it](#run-it)

</div>

<a id="product"></a>
## DärisAI

**Didn't understand everything? That's okay.**

DärisAI is a classroom intelligence layer for the moment a lecture loses the room. A student joins with a six-character code, taps once when they lose the thread, and the professor sees a calm, aggregate Ripple instead of a chat feed or a list of names.

No student accounts. No microphones. No individual signal history.

The product brings four things into one loop:

- a quiet **Signal** for students;
- a deterministic, room-level **Ripple** for the professor;
- **lecture-grounded Replay and study cards** after the lecture;
- **evidence-linked BriefNext and Handoff** that a professor reviews and approves before publication.

DärisAI is open source under the MIT License. The current branch is prepared for the CyberKórme demonstration; it is not a claim of public production deployment or of fully verified live AI.

<a id="problem"></a>
## The problem: confusion is invisible

In a large lecture, the student who is lost rarely interrupts. Asking a question can feel exposing; a chat stream rewards the loudest voice; clickers and learning platforms often collect identities before they collect insight. Meanwhile, the professor sees attention on the surface and has little evidence about the moment the room actually lost the thread.

Generative tools add a second problem. An AI answer that is fluent, unattributed, or quietly wrong can make a classroom less certain, not more certain. DärisAI starts from the opposite direction: **make the room observable first, then ground every explanation in the lecture evidence.**

<a id="vision"></a>
## Product vision

**A classroom where asking is low-friction and evidence travels with every explanation.**

DärisAI treats the lecture as a shared workspace, not a surveillance surface. Students leave only temporary, pseudonymous capabilities. Professors get room-level patterns they can act on: pause, explain again, revisit a moment, and prepare the next session.

The system is deliberately modest about AI:

- the realtime Signal → Ripple path is deterministic and never calls an LLM;
- generated explanations must cite supplied lecture fragments or be refused;
- a deterministic, quote-based template is always labelled `source=template`;
- `source=live` is used only when a real configured provider produced validated text;
- a professor decides what becomes published Handoff material.

<a id="capabilities"></a>
## Core capabilities

| Capability | What it does |
| --- | --- |
| **Signal & Ripple** | Anonymous join, one-tap confusion signals, reconnect-safe acknowledgements, deterministic room intensity and a professor live room. |
| **Temporal RAG** | Lecture-scoped hybrid retrieval over timestamped transcripts and PDF fragments, with temporal context around the confused moment. |
| **Socratic Replay** | Students revisit their own confirmed moments, read the transcript excerpt, and work through a guiding question. |
| **GapCards** | Short study cards generated from confirmed moments and saved on the student's device. |
| **BriefNext & Handoff** | Evidence-linked recommendations for the next lecture and a publishable student Handoff, both behind professor approval. |
| **Materials** | PDF ingestion through a background worker, page-aware fragments, embeddings, citations and original-file retention. |
| **Cohort Memory & autonomy** | Course-level structural gaps and server-authoritative autonomy that stays locked by default. |

<img src="brand/readme/gallery/experience-composite.png" alt="DärisAI live professor room with aggregate Ripple and a mobile student Signal screen, from the current production build and synthetic data." width="100%" />

<p align="center"><sub>The current product in a synthetic local run: the professor's live room on desktop and the student Signal screen on a phone. The data are test data.</sub></p>

<a id="signal"></a>
## Signal & Ripple

<img src="brand/diagrams/workflow.png" alt="The DärisAI product loop: join by code, tap Signal, aggregate in a 20-second Redis window, compute deterministic Ripple, and revisit the moment." width="100%" />

A student opens the join link or lecture QR, enters six characters, and gets two short-lived, separately scoped capabilities: a Signal Token for live participation and a Replay Token for after the lecture. No account, profile, name, email, or microphone is involved.

When a student taps **I don't understand**, the gateway validates the pseudonymous token, lecture membership and payload, then a Redis Lua script applies:

1. idempotency for the student's `(token_hash, client_seq)`;
2. a 15-second per-student cooldown;
3. the 20-second signal window and 60-second active-participant set.

The Ripple evaluator is browser-free and deterministic. It applies a threshold of `max(3, ceil(0.15 × active))`, an EWMA with `α = 0.4`, hysteresis, and a broadcast cap of two updates per second. Redis Pub/Sub fans out events to the local WebSocket registry. The supported deployment shape is **one API worker** until evaluator ownership is redesigned.

Silence is reported as `few_signals`, never as understanding. A small room is `insufficient_participation`, never a confident judgement. The professor can pause, resume, end and revisit the moment; their view never contains a student identity.

<img src="brand/diagrams/signal-ripple.png" alt="Signal and Ripple rules, room states, and the privacy boundary: no names, no chat feed, no individual signal timeline, no LLM in the realtime path." width="100%" />

<table>
<tr>
<td width="66%" valign="top"><img src="brand/readme/gallery/professor-live.png" alt="Professor live room with aggregate Ripple from a synthetic 24-student WebSocket load." width="100%" /><br /><sub><strong>Professor live room</strong> — aggregate state, join code and lecture controls. Synthetic WebSocket load, 24 connected clients.</sub></td>
<td width="34%" valign="top"><img src="brand/readme/gallery/student-mobile.png" alt="Mobile student Signal screen with a locally confirmed signal." width="100%" /><br /><sub><strong>Student Signal</strong> — one tap, local confirmation, no name attached.</sub></td>
</tr>
</table>

<a id="replay"></a>
## Temporal RAG and Socratic Replay

A replay is not a generic chatbot answer. It starts from a moment the student actually marked, then retrieves evidence around that offset from the same lecture.

- **Lecture isolation.** Every transcript, document fragment and vector lookup is filtered by `lecture_id`.
- **Hybrid retrieval.** Dense multilingual E5 embeddings, BM25 lexical matching and reciprocal-rank fusion are combined with a temporal window around the confused moment. A PDF page or timestamped transcript quote is citable only when it was supplied to the turn.
- **Evidence first.** The retrieval context has a bounded window and a context-character cap. If evidence is insufficient, the system refuses rather than inventing an explanation.
- **Socratic turn.** The student receives a question or a short reflection prompt, can answer in their own words, and can mark the outcome. The reply must pass schema, citation, answer-leak and groundedness checks before it can be shown as `live`.
- **Honest fallback.** If no provider is configured, the provider fails, or validation rejects the output, the system returns a deterministic quote-based response labelled `source=template` with `fallback_used=true`. It never relabels that output as live AI.

<img src="brand/readme/gallery/replay.png" alt="Replay review screen showing a confirmed moment, the transcript quote around it and a lecture-grounded review action." width="100%" />

<img src="brand/readme/gallery/gapcards.png" alt="A GapCard generated from a confirmed moment and saved on the student device." width="100%" />

<a id="intelligence"></a>
## GapCards, BriefNext and Handoff

**GapCards** turn a confirmed moment into a small, focused review card. The answer is anchored in a quoted lecture fragment; progress and "Got it" / "Review again" decisions stay in the student's browser, not in a student profile.

**BriefNext** and **Handoff** use the same evidence boundary for the professor:

- **BriefNext** is a short, evidence-linked note about what to revisit in the next lecture. It is a draft until the professor approves it.
- **Handoff** is a student-facing seminar task. It must be approved and explicitly published; publishing creates a time-limited public link, and the professor can revoke it.
- Both surfaces preserve the source label and validation state with the saved insight. They are not auto-published by AI.
- PDF fragments may support Replay and GapCards; BriefNext and Handoff remain transcript-only in the current contract.

<table>
<tr>
<td width="50%" valign="top"><img src="brand/readme/gallery/summary.png" alt="Factual post-lecture summary with aggregate signals, distinct participants, moments to explain and a minute chart." width="100%" /><br /><sub><strong>Factual summary</strong> — observed aggregates and moments to explain, not inferred understanding.</sub></td>
<td width="50%" valign="top"><img src="brand/readme/gallery/brief.png" alt="BriefNext and Handoff review screen with evidence-linked concepts and approval controls." width="100%" /><br /><sub><strong>BriefNext / Handoff</strong> — evidence, decisions and approval before anything is published.</sub></td>
</tr>
</table>

<a id="materials"></a>
## Materials and PDF processing

Professors can import a timestamped transcript and upload lecture PDFs. Material processing runs in its own worker, not in the request that uploaded the file.

- upload validation checks authentication, declared length, hourly limits, content type and magic bytes;
- PostgreSQL is the queue: claim, lease, fence and attempt accounting prevent two workers from publishing the same result;
- extraction uses `pypdf`, page numbers, chunking and garbled-page warnings, with page-count, cumulative character and wall-time caps;
- fragments enter the same lecture-scoped corpus as the transcript, so Replay and GapCards can cite `PDF · p. N` when the retrieved context includes that page;
- original files are retained only for a configured period and then swept; raw audio is never stored; audio uploads, when configured, go through a Whisper-compatible adapter.

DeepSeek and Groq are optional server-side providers. Groq credentials were unavailable for this milestone, so the CyberKórme path uses prepared transcripts and keeps STT disabled. No provider key is read by the browser.

<a id="security"></a>
## AI security and privacy architecture

<img src="brand/diagrams/axiom-architecture.png" alt="System architecture: student PWA and professor workspace behind Caddy; Next.js, FastAPI, WebSocket gateway and materials worker; PostgreSQL with pgvector, Redis, local E5 embeddings and optional DeepSeek with deterministic fallback." width="100%" />

**The privacy boundary.** PostgreSQL stores aggregates and professor identity, never a student table, student name, email, persistent dialogue or individual signal history. Redis holds short-lived, lecture-scoped pseudonymous material: token hashes, windows, cooldowns and Pub/Sub state. Confirmed moments and GapCards live in the student's browser. A Signal Token cannot authorize Replay or professor actions; a Replay Token cannot authorize live signals.

**Demo isolation.** A demo reset advances a persistent `session_epoch`, closes old student sockets, purges lecture-scoped Redis state, resets group counters, and invalidates old Signal, Replay, moment and signed state capabilities. Old participants cannot re-enter the next run. Demo expiry and replay close time are enforced server-side.

**AI safety controls.** Transcripts, PDFs, student text and history are untrusted data. The pipeline combines strict schemas, citation validation against supplied fragments, answer-leak checks, prompt-injection pattern checks, structured prompt serialization, bounded context and output, timeouts, retries, concurrency limits and per-lecture generation budgets. Optional LLM judges add semantic groundedness scoring; they are fallible models too. A valid quote proves attribution, not that the quote supports every claim.

**Honest limits.** No prompt-injection immunity or zero-hallucination claim is made. A valid citation no longer overrides a failed groundedness score. Group uniqueness thresholds are token-level and not Sybil-resistant; they are not a count of people. The adversarial harness records deterministic, mock-provider, optional real-DeepSeek and end-to-end API layers separately — a blocked live layer is not reported as a pass.

<a id="architecture"></a>
## System architecture

DärisAI is a modular monolith, not a fleet of microservices.

- **Web:** Next.js App Router frontend, PWA shell, accessible design system, light/dark themes, EN/RU/KK copy, local IndexedDB study state.
- **API:** FastAPI application with REST endpoints and a WebSocket gateway; an in-process Ripple evaluator runs alongside the API; one worker is the supported shape.
- **Data:** PostgreSQL 16 with the `pgvector` extension for lecture memory, transcript/PDF fragments, aggregates, insights and approval history; Redis 7 for TTL-scoped realtime state, Pub/Sub and budgets.
- **Worker:** a separate materials worker using PostgreSQL queue claims and leases; no Redis task broker is required.
- **AI:** local `intfloat/multilingual-e5-small` embeddings via ONNX on CPU, with an optional server-side OpenAI-compatible provider (DeepSeek) and a deterministic quote-based `template` fallback. There is no automatic provider switch.
- **Edge:** Caddy terminates HTTPS/WSS, redirects HTTP to HTTPS, sends security headers and proxies only `/api/*`, `/ws`, `/ready` and `/health` to FastAPI. PostgreSQL and Redis are never published publicly.

The complete contracts are in [`docs/architecture/API_CONTRACTS.md`](docs/architecture/API_CONTRACTS.md) and [`ARCHITECTURE.md`](ARCHITECTURE.md).

<a id="stack"></a>
## Technology stack

| Layer | Current stack |
| --- | --- |
| Frontend | Next.js 16, React 19, TypeScript 5.9, Tailwind CSS 3.4, Vitest, Playwright |
| Backend | Python 3.12+, FastAPI 0.136, Pydantic 2.13, asyncpg, Redis 6 client, Uvicorn |
| Data | PostgreSQL 16, pgvector 1.0, Redis 7 in production |
| AI | ONNX Runtime + `intfloat/multilingual-e5-small`, optional DeepSeek OpenAI-compatible API, optional Whisper-compatible STT |
| Delivery | Docker Compose, multi-stage Dockerfiles, Caddy 2, GitHub Actions |
| Quality | Ruff, strict mypy, pytest, Hypothesis, Vitest, Testing Library, Playwright + axe |

<a id="evidence"></a>
## Verified results

<img src="brand/diagrams/metrics.png" alt="Verified CyberKórme results: 431 backend tests passed with 2 skipped, 437 frontend tests, 46/46 adversarial cases executed, two real WebSocket demo cycles with 40 synthetic students each, 19/22 Playwright E2E, and a verified database restoration. It also states the remaining blockers." width="100%" />

These are the current branch's recorded results, not projections or production SLAs:

| Check | Result |
| --- | --- |
| Backend tests | **431 passed, 2 skipped** — Ruff clean, strict mypy clean (105 source files) |
| Frontend unit tests | **437 passed** in 52 files — ESLint, TypeScript and production build passed |
| Adversarial evaluation | **46/46 executed** — deterministic 35/35, mock provider 6/6, end-to-end API 5/5; **real DeepSeek layer blocked (0 samples, no key)** |
| Real WebSocket demonstration | Two cycles × 40 synthetic students; 40 accepted signals per cycle; 42 Ripple updates per cycle; old Replay token rejected with HTTP 401 after reset; 81.28 s total |
| Local production stack | Caddy HTTPS/WSS, API, worker, PostgreSQL, Redis, web and backup healthy; only Caddy published host ports |
| Backup and restore | 220,121-byte custom dump with verified checksum; restored into `daris_restore`; 9 migrations, pgvector 1.0.0 |
| Playwright E2E | **19 passed, 3 failed** — two locale/landing checks and one fresh-account workflow; the failures are recorded, not hidden |
| Not verified | Real DeepSeek generation/adversarial run in this environment; public VPS/DNS/firewall deployment; off-host encrypted backup sync |

The adversarial coverage includes direct and indirect prompt injection, document-context injection, multilingual instruction manipulation, system-prompt disclosure attempts, answer leakage, fabricated citations, cross-lecture isolation, invalid model output, provider failure fallback and replay-state tampering. Live-model safety coverage is **0 cases in this run**; the 46 passing cases must not be presented as live-model resistance.

Full method and limits: [`CYBERKORME_FINAL_VERIFICATION.md`](docs/reports/CYBERKORME_FINAL_VERIFICATION.md) · [`GUARDRAILS_REPORT.md`](docs/reports/GUARDRAILS_REPORT.md) · [`RETRIEVAL_BENCHMARK.md`](docs/reports/RETRIEVAL_BENCHMARK.md).

Latency and load measurements from earlier runs remain in [`PERFORMANCE_REPORT.md`](docs/reports/PERFORMANCE_REPORT.md). This rebranding did not rerun those benchmarks and treats them as historical evidence, not current SLAs.

<a id="cyberkorme"></a>
## CyberKórme demonstration

The competition path uses the real API, PostgreSQL, Redis and WebSockets, with synthetic students and a bundled synthetic lecture. It is orchestrated by [`scripts/judge_demo.py`](scripts/judge_demo.py).

1. Provision a professor invite with `python -m app.provision`; the development seed is never enabled in production.
2. Create an isolated demo lecture with an imported transcript.
3. Start the lecture, open the QR/fullscreen presentation, and join 40 synthetic students through the real join flow.
4. Send real Signal frames over WebSockets and watch the deterministic Ripple update.
5. End the lecture and generate Replay, GapCards, BriefNext and Handoff.
6. Approve and publish Handoff; then reset the demo. The next cycle uses fresh credentials; old credentials and sockets are invalid.
7. Repeat the complete cycle. In the verified two-cycle run, cycle 2 rejected the previous Replay token with HTTP 401.

<table>
<tr>
<td width="58%" valign="top"><img src="brand/readme/gallery/presentation.png" alt="Fullscreen lecture presentation with join code and QR." width="100%" /><br /><sub><strong>Projector view</strong> — code and QR for anonymous joining.</sub></td>
<td width="42%" valign="top"><img src="brand/readme/gallery/student-ended-mobile.png" alt="Mobile student screen after the lecture has ended." width="100%" /><br /><sub><strong>After the lecture</strong> — the student's own moments lead into Replay.</sub></td>
</tr>
</table>

With DeepSeek disabled, the verified run returns labelled `template` responses for BriefNext, Handoff and Replay. This is an intentional offline path, not a claim of live AI. An exhibition contingency plan and exact commands are in [`docs/guides/JUDGE_DEMO.md`](docs/guides/JUDGE_DEMO.md). Raw evidence: [`judge-demo-prod-two-cycles.json`](artifacts/evals/cyberkorme/judge-demo-prod-two-cycles.json).

<a id="run-it"></a>
## Local development and production deployment

### Run locally

Requirements: Python 3.12+, Node 24, pnpm, PostgreSQL 16+ with pgvector, Redis 5+ (Redis 7 in Docker).

```bash
cp .env.example .env
docker compose up --build
# web: http://localhost:3000 · API: http://localhost:8000
# development invite: DARIS-TEACH-2026 (never use in production)
```

Or run the services directly:

```bash
cd backend
python -m venv .venv
python -m pip install -e ".[dev]"
python -m app.migrate
python -m app.seed
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

cd ../frontend
pnpm install --frozen-lockfile
pnpm dev
```

### Production shape

Production is separate on purpose: `docker-compose.prod.yml` uses only `PROD_*` values, a generated `.env.production`, private PostgreSQL/Redis, authenticated Redis, Caddy, health checks, restart policies, persistent volumes and a daily backup service. A development `.env` cannot override it.

```bash
python3 scripts/generate_prod_env.py --domain your-domain.example --email admin@your-domain.example
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm api \
  python -m app.provision --name "Professor Name"
```

The generated invite is printed once; only its keyed hash is stored. The deployment guide also covers HTTPS/WSS verification, DNS/firewall prerequisites, backups, restore testing and rollback. **This branch has been verified against a local production-shape stack, not deployed to the existing VPS.**

- [Deployment guide](docs/guides/DEPLOYMENT.md) — prerequisites, secrets, Caddy, backups and restore
- [Rollback runbook](docs/guides/ROLLBACK.md) — image rollback and database restore policy
- [AI provider setup](docs/guides/AI_PROVIDER_SETUP.md) — DeepSeek, local embeddings, STT configuration
- [Developer onboarding](docs/guides/ONBOARDING.md) — first-run walkthrough

<a id="docs"></a>
## Project documentation

| Area | Start here |
| --- | --- |
| Overview | [Architecture](ARCHITECTURE.md) · [Documentation map](docs/README.md) |
| Contracts | [API and WebSocket contracts](docs/architecture/API_CONTRACTS.md) · [OpenAPI](docs/contracts/openapi.json) |
| Data | [Database schema](docs/architecture/DB_SCHEMA.md) · [Materials pipeline](docs/architecture/MATERIALS_PIPELINE.md) |
| AI | [Axiom architecture](docs/architecture/AXIOM_ARCHITECTURE.md) · [Guardrails](docs/architecture/GUARDRAILS.md) · [Retrieval benchmark](docs/reports/RETRIEVAL_BENCHMARK.md) |
| Safety | [Security and privacy model](docs/architecture/SECURITY_PRIVACY.md) · [CyberKórme audit](docs/reports/CYBERKORME_AUDIT.md) · [Final verification](docs/reports/CYBERKORME_FINAL_VERIFICATION.md) |
| Demo and delivery | [Judge demo](docs/guides/JUDGE_DEMO.md) · [Deployment](docs/guides/DEPLOYMENT.md) · [Rollback](docs/guides/ROLLBACK.md) |
| Contributions | [Contributing](CONTRIBUTING.md) · [Brand guide](docs/design/BRAND.md) · [Build log](docs/BUILD_LOG.md) |

The docs directory contains the full implementation record, architecture decisions, handover notes, runbooks and raw verification evidence.

<a id="contributors"></a>
## Contributors and license

DärisAI is built by the **DärisAI contributors**. Product, engineering and research work has been shared across the team: Ram (pitch and QA), Bakdaulet Sotsial (backend, AI, security and infrastructure), and Adilet and Nurzhigit (demo journey, logic and design). The Git history is the authoritative record of individual contributions.

The project is released under the [MIT License](LICENSE). Copyright (c) 2026 DärisAI contributors. No institutional adoption, funding or customer claims are made.

<p align="center"><sub>DärisAI · Local-first intelligence. Human-centered education.</sub></p>
