# CyberKórme backend audit and execution plan

**Audit date:** 18 December 2026  
**Audited branch:** `feat/cyberkorme-backend-completion`, created from `origin/main`
(`26ce770e2bc24b395165c5c7cf674b2d36fe49df`).  
**Planning source:** «DärisAI: что нужно сделать к CyberKórme», 18 December 2026
(6 pages).  
**Out of scope:** host/DNS/firewall changes, paid services, third-party
infrastructure testing, and the outdated `feat/vercel-supabase` branch.

## 1. Baseline at a glance

The current `main` is substantially newer than the phase labels in `AGENTS.md`
and the 25 November handover. Professor auth and ownership, lecture lifecycle,
transcript import and audio STT, anonymous joins, the real WebSocket gateway,
deterministic Ripple, temporal/hybrid RAG, Replay, GapCards, BriefNext, Handoff
approval, PDF materials, and a first demo orchestration are present in code.
The old `feat/vercel-supabase` branch differs from `main` in 428 files and was
not touched.

Baseline verification on the untouched branch:

- Ruff (`app tests evals`): passed.
- Strict mypy (`app`): passed with the project-local dependency set.
- PostgreSQL 16 + pgvector 1.0.0 and Redis are available locally through an
  isolated test container/process.
- Baseline backend pytest: recorded in the final verification section below.
- Docker daemon is now available locally; no VPS, domain, DNS, firewall or
  external deployment was touched.

The documentation has material drift from the implementation: several security
and deployment pages still describe Phase 1 ("no LLM", "no materials",
"no cloud deployment") while the code contains Phase 2/3 features. Those pages
must not be used as evidence of either completion or non-completion; this audit
uses the code, migrations and tests as primary evidence.

## 2. Requirement review

| Planning requirement | Main already provides | Confirmed gap before this branch |
| --- | --- | --- |
| Real DeepSeek, not fake output labelled live | OpenAI-compatible adapter, structured JSON, E5 embeddings, prompts, honest `live/template/prebaked` source labels, prebake script and fixtures | Live provider verification needs an explicit, reproducible layered runner and a transparent blocked result when no credential is supplied |
| Replay, GapCards, BriefNext, Handoff | Real services, approval state machine, citations, template fallback, prebaked fixtures | Replay close time is not enforced server-side; old stateless Replay capabilities survive demo reset |
| Adversarial evals across RU/KK/EN | Deterministic citation/leak/grounding/structure checks and a small fake-provider set | Current `evals.adversarial` has no real-DeepSeek or end-to-end API layer; required categories and sample sizes are not explicit |
| Transcript/audio and PDF materials | Timestamped transcript import, Whisper-compatible STT, PDF worker + pgvector retrieval | Uploaded PDF extraction has page-level stall protection but no cumulative deadline or total-text cap |
| Isolated demo, expiry and safe reset | Owned `demo_sessions`, `is_demo`, cleanup endpoint, 40-student orchestration script | Expiry is only checked by reset/cleanup; reset leaves Redis/group/Ripple state and old Signal, Replay, moment and state tokens valid for the next run |
| Demo demo path | QR URL, real joins and WS signals, post-lecture APIs | No demo-specific UI is in backend scope; `judge_demo.py` hard-codes a localhost Origin and does not perform two full cycles |
| Application security | Scoped HMAC tokens, JWT issuer/audience/expiry, ownership checks, private-origin validation, upload guard, rate limits, privacy manifest | No global small-body cap; admission caps missing for WS; join preview is unthrottled; production accepts `ws://`; production does not require distinct app secrets |
| Production VPS with Caddy | Dev/service Dockerfiles, pgvector, Redis, API, worker and web images | No production Compose file, no Caddy, dev compose overrides URLs/seeds/credentials, no backup/restore/rollback automation, no production professor provisioning |
| Backups, migration and rollback | Transactional checksum-verified migrations; persistent volumes in dev Compose | No `pg_dump` schedule, restore procedure/test, immutable release tags or rollback runbook |

## 3. Prioritized findings

### P0 — must fix before an exhibition reset can be trusted

1. **Demo generation is not rotated.** `DemoService.reset` clears four SQL
   tables but keeps the lecture UUID, `demo_run_id`, Redis token hashes,
   windows, totals, groups, Ripple engine and old Replay capabilities. After
   the next `start`, a student from the previous run can signal again with the
   retained socket/token; old Replay tokens work again after the next `end`.
   Relevant code: `backend/app/services/demo.py`,
   `backend/app/services/tokens.py`, `backend/app/realtime/gateway.py`,
   `backend/app/axiom/replay.py`, `backend/app/axiom/state.py`.
2. **Demo TTL is not an access boundary.** Preview, join, WS hello, professor
   control and Replay only check lecture status. Expired demos remain usable
   until somebody calls cleanup. Signal/Replay TTLs can also outlive the demo.
3. **Reset omits group counters and Redis state.** `lecture_groups` counters
   survive; `daris:total`, windows, cooldowns, group sets and Ripple state are
   not cleared. This can suppress new signals and resurrect old totals.
4. **Replay close time is not enforced.** A token with `replay_closes_at` in
   the past gets a 60-second TTL (`max(60, remaining)`), and every Replay /
   GapCards endpoint checks only `ended` + transcript.

### P1 — production and security blockers

5. **Only a development Compose stack exists.** It publishes DB/Redis/API/web
   directly, hard-codes dev URLs and `AUTO_SEED=true`, and cannot be used for
   HTTPS/WSS behind Caddy. There is no Caddyfile, production env contract,
   backup, restore or rollback runbook.
6. **No secure production professor provisioning path.** Seed data is disabled
   outside development, but no operator command creates or rotates an invite.
7. **Production config accepts insecure or reusable values.** `PUBLIC_WS_URL`
   can be `ws://` in production; the three app secrets are only length-checked,
   not required to be independent; no WSS URL validation.
8. **Public JSON bodies are unbounded before handler/rate checks.** Material
   uploads have a pre-body guard, but `/auth/professor` and `/join` can receive
   arbitrary JSON before their limits execute. The guard is also tied to the
   default API prefix.
9. **WS admission is not capped.** Unauthenticated sockets can accumulate
   until hello timeout; one valid token can open many connections, each with
   a new burst bucket. This contradicts the "capped connections" wording in
   `SECURITY_PRIVACY.md`.
10. **Join preview is unthrottled and replay offsets are unbounded.** The
    preview route bypasses the join limiter, and extremely large offsets can
    produce a database range 500 instead of a validation error.
11. **PDF extraction can consume unbounded work per upload.** There is a page
    count and per-page stall watchdog, but no total text cap or cumulative
    deadline; cancelling a coroutine around `asyncio.to_thread` does not stop
    the worker thread. This is a residual resource-exhaustion risk.

### P2 — evidence, privacy wording and maintainability

12. **AI security evidence is incomplete.** No live-DeepSeek adversarial
    layer and no end-to-end API adversarial layer; no measured false-positive
    rate or per-language sample breakdown. Existing 32 deterministic/fake
    checks must not be presented as prompt-injection resistance.
13. **Group privacy is not Sybil-resistant.** `/join` can mint unlimited
    token hashes from one client; the "3 unique tokens" threshold is not
    3 people. This must be documented honestly (and not called anonymity
    against a determined single participant).
14. **Replay token hashing semantics were misleading in older docs.** Replay
    tokens are stateless signed capabilities, not stored hashes; docs and API
    contract must reflect the implemented design and its revocation model.
15. **Verification/documentation drift.** `AGENTS.md`, `HANDOVER.md`,
    `GUARDRAILS.md`, `SECURITY_PRIVACY.md` and the deployment guide contain
    stale Phase 1 statements or contradictory timeout/lifecycle claims.

## 4. Execution plan (small reviewable commits)

1. **Audit + branch** — this document; no production behaviour changed.
2. **Demo session isolation** — add a persistent `lectures.session_epoch`,
   bind Signal/Replay/moment/state credentials to it, advance it on reset,
   clamp token TTLs to demo expiry, reject expired demos at join/WS/control/
   Replay, purge lecture-scoped Redis keys, reset group counters, close old
   student sockets, rotate epoch before deleting state, and add integration
   tests covering two full demo runs.
3. **Replay closure** — enforce `replay_closes_at` in all Replay/GapCards
   paths and stop issuing useable replay credentials after closure.
4. **Application guardrails** — add production WSS validation + distinct
   secret validation, a streaming request-body cap, WS admission caps,
   preview rate limiting, offset upper bounds, prefix-aware upload guard and
   PDF total-work caps; add focused tests.
5. **Production infrastructure** — add `docker-compose.prod.yml` (distinct
   `daris-ai-prod` project, required `PROD_*` interpolation, only Caddy
   published, internal DB/Redis, health checks, restart policies, persistent
   volumes), `deploy/Caddyfile`, `.env.production.example`, secret-generating
   env bootstrap, operator professor provisioning/rotation CLI,
   `scripts/backup.sh`/`restore.sh`, systemd timer example, deployment and
   rollback docs, and config tests. Keep dev Compose explicitly dev-only and
   unable to pair with production env.
6. **AI security harness** — extend `evals.adversarial` with explicit
   deterministic, mock-provider, optional real-DeepSeek and optional live-API
   layers; add harmless multilingual synthetic cases and PDF fixtures; save
   raw JSON with real sample sizes, pass rates, false positives, latency and
   limitations. A missing credential must produce a blocked result, never a
   fabricated live pass.
7. **Demonstration and final QA** — update `judge_demo.py` for production
   Origin/TLS and repeatable two-cycle reset proof; run it against the real
   local API, PostgreSQL and Redis; validate production Compose/Caddy through
   Docker, backup dump + restore into a fresh database, migrations, frontend
   checks, WS load test, secret scan; record actual outputs and unresolved
   blockers in `BUILD_LOG.md` and the final verification report.

## 5. Explicit non-claims and pending approvals

- No live provider credential was present in the process environment at audit
  time. Live DeepSeek checks will be attempted only if a credential is supplied
  through local environment/secret storage; otherwise that layer is reported
  as blocked, while deterministic, mock and local API layers remain measured.
- No deployment to the existing Debian VPS, DNS change, firewall change, paid
  service or destructive production operation is performed in this branch.
- No absolute prompt-injection immunity or zero-hallucination claim will be
  made. Citation checks prove attribution/existence, not semantic entailment.
- The older `feat/vercel-supabase` branch is intentionally not merged,
  rebased, force-pushed or reused.

