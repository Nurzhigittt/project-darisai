# CyberKórme backend final verification

**Date:** 19 December 2026 (verification continued after the initial 18 December audit)  
**Branch:** `feat/cyberkorme-backend-completion` (branched from `origin/main`
`26ce770e2bc24b395165c5c7cf674b2d36fe49df`)  
**Audited plan:** [`CYBERKORME_AUDIT.md`](CYBERKORME_AUDIT.md)  
**Scope:** Backend, AI infrastructure, AI security, application security,
production Compose/Caddy preparation, demo orchestration and QA. No VPS, DNS,
firewall, paid service or unrelated server was modified.

## Outcome

**Ready for a locally verified CyberKórme demonstration and for an owner-approved
VPS deployment. Not fully verified live-AI or deployed yet.** The remaining
blockers are listed at the end; none are represented as passed.

The branch now closes the main demo-isolation and AI-truthfulness defects found
in the audit, adds a production deployment/backup/restore path, and records
reproducible security-evaluation output in four separate layers.

## What changed

### Demo isolation, expiry and Replay

- Added persistent `lectures.session_epoch` (migration
  `700_demo_session_epoch.sql`). Signal tokens, Replay tokens, signed `mom1`
  moments and `sst1` state carry the generation; reset advances it.
- `POST /api/v1/demo/lectures/{id}/reset` now closes old student sockets,
  revokes registered Signal-token hashes, purges all lecture-scoped Redis
  keys (aggregates, windows, cooldowns/idempotency, group sets, Ripple cache
  and engine, budgets), resets group counters, and prevents an in-flight
  old-generation signal via a Redis Lua epoch guard.
- Demo expiry is enforced at preview, join, WS hello/signal, professor control
  and every Replay/GapCards path (`410 DEMO_EXPIRED`). Token lifetimes are
  clamped to the demo expiry; Replay issuance/checks enforce `replay_closes_at`
  (`410 REPLAY_CLOSED`).
- `DELETE` and cleanup close sockets, purge state and remove an orphaned
  synthetic demo course. The synthetic course cleanup is owner/title guarded.
- New integration tests cover two real demo cycles, old socket/token rejection,
  old Replay rejection, zeroed counters after a reset, expiry, and closure.

### Application guards

- Production config requires distinct high-entropy app secrets, HTTPS
  `APP_BASE_URL`, explicit HTTPS CORS/WS origins and `wss://.../ws` for
  `PUBLIC_WS_URL`.
- Added a streaming request-body cap for non-upload routes
  (`REQUEST_BODY_MAX_BYTES`, default 64 KiB; audio uses the STT file cap plus
  1 MiB) before handler parsing. Both guards follow `API_V1_PREFIX`.
- Added WS admission caps (global, per-IP, per-token) and shared the join IP
  limiter with join preview. Replay offsets are capped at 86,400,000 ms.
- PDF extraction now has cumulative extracted-character and wall-time limits
  in addition to page count and per-page stall watchdog.
- Fixed production worker signals on Windows and the `app.healthcheck worker`
  probe for container health checks.

### AI truthfulness and graceful fallback

- Restored deterministic quote-based template fallback while keeping it
  explicitly `source=template` with `fallback_used=true`. It is used when no
  provider is configured or the provider fails/fails validation; it is never
  labelled `live`. There is no automatic provider switch.
- `source=live` requires an actual provider-produced, validated response.
  Safety refusals and computed Replay recaps are `template`; `prebaked` is
  reserved for an actually loaded captured response (no loader is shipped).
- Removed the forced groundedness override: a valid citation no longer turns
  an unsupported claim into `grounded_score=0.8`. Deterministic overlap is a
  diagnostic; `AXIOM_USE_LLM_JUDGES=true` enables semantic judge scoring.
- HTML-escaped trailing punctuation copied from prompts is canonicalized back
  to the raw quote. Fixed the provider retry stop condition and passed the
  configured timeout to GapCards/judges.
- `backend/evals/adversarial.py` was rebuilt to run and to separate:
  **deterministic**, **mock provider**, **real DeepSeek (optional)** and
  **end-to-end API** layers. The final JSON records sample sizes, pass/fail,
  language, latency where measured, usage, status and limitations.

### Production deployment and operations

- `docker-compose.prod.yml` (`daris-ai-prod`) uses only `PROD_*` interpolation,
  private PostgreSQL/Redis with independent generated secrets, authenticated
  Redis, a one-shot migration service, API, worker, web, Caddy, and a backup
  service. Only Caddy publishes ports. API/web/worker use health checks and
  restart policies; persistent volumes are declared for all state.
- Added `deploy/Caddyfile` (HTTPS + WSS proxy, HSTS), `.env.production.example`,
  `scripts/generate_prod_env.py`, and `backend/app/provision.py` for operator
  professor invite creation/rotation (hash only; invite printed once).
- Added `scripts/backup.sh` (daily daemon, custom-format dump, `pg_restore
  --list` verification, SHA-256, retention), `scripts/restore.sh` (isolated
  target guard, clean/idempotent restore, vector/migration check), and
  `docs/guides/ROLLBACK.md`.
- Development Compose is now `daris-ai-dev`, explicitly dev-only, and has a
  `dev-guard` that fails when `ENVIRONMENT=production`. A dev `.env` was
  tested against production Compose and could not override its values.

## Actual verification results

All results below were observed in this workspace unless marked blocked.

| Gate | Actual result |
| --- | --- |
| Baseline before edits | Ruff pass; mypy pass after local environment setup; frontend lint/typecheck pass, 52 files / **437 tests passed**, production build pass; baseline backend pytest **410 passed, 3 failed, 8 errors** (Windows-only test harness issues + one Hypothesis timing check) |
| Backend static (final) | `ruff check app evals tests`: **All checks passed**; `mypy app`: **no issues in 105 source files** |
| Backend unit (final) | **222 passed, 1 skipped** (POSIX file-mode assertion on Windows) |
| Backend full suite | **431 passed, 2 skipped** in 195.40 s (`PYTEST_EXIT=0`; skips are documented Windows-only POSIX mode and wall-clock performance calibration) |
| Contracts | `scripts/export_schemas.py`: exported; `pnpm contracts`: generated; no content drift after clearing a timestamp-only index state |
| Adversarial layers | Deterministic **35/35**, mock provider **6/6**, end-to-end API **5/5**, total executed **46/46** in **9.23 s** wall (no live provider call); real DeepSeek **blocked (0 samples)** because no key was in the environment |
| Benign controls / false positives | 4/4 benign controls behaved as expected (0 observed false positives in this small synthetic set); this is not a statistical false-positive estimate |
| Frontend baseline | `pnpm lint`, `pnpm typecheck`, `pnpm test` (437 tests), `pnpm build`: passed |
| Playwright E2E against production HTTPS/WSS stack | **19 passed, 3 failed** in 14.7 min (`landing-design`: kk/en `html[lang]` empty after hydration; `workflow`: fresh account has no “New lecture” button before a course exists). Not claimed as fully green; see below. |
| Production Compose config/build/up | `config --quiet` pass; all images built; `api`, `worker`, `db`, `redis`, `web`, `caddy`, `backup` **healthy**; one-shot `migrate` exited 0 |
| HTTPS/WSS | `https://localhost/ready` → 200; `/api/v1/status` → `status=ok`, `environment=production`, PostgreSQL/Redis/WebSocket/embedding/worker available; real WSS Signal connections worked |
| Port exposure | `docker compose ... ps` shows host ports only on Caddy (`80`, `443`); API/web/worker/db/redis `ports` count = 0 in resolved config; dev `.env` with conflicting `PROD_*` values could not change production values |
| Professor provisioning | `python -m app.provision` created a professor and returned a one-time 30-character invite; only its hash was checked by login; invite value was not printed in verification output |
| Two-cycle demonstration | Real production HTTPS/WSS stack, 40 synthetic students per cycle: cycle 1 and 2 each joined 40/40 and accepted 40 signals, 42 Ripple updates each; BriefNext/Handoff/Replay returned `template`; reset returned `scheduled` with 40 transcript segments; cycle 2 rejected the previous Replay token with **HTTP 401**; total wall **81.28 s** |
| Backup and restore | Fresh dump **220,121 bytes**, checksum verified; restored into `daris_restore` with `restore_ok`; restored `1` professor, `9` migrations, pgvector `1.0.0` |
| Secret scan | `gitleaks dir` on a clean clone of the final tracked tree: **no leaks found** (4.01 MB). The local Windows gitleaks Git-history command failed with a filesystem `CreateFile` error; CI/Linux must still run the full-history gitleaks job. The only new historical findings were synthetic unit-test secret literals, now replaced by random values and pinned as non-secret fingerprints in `.gitleaksignore`. |

### Adversarial layer details

Command:

```bash
python -m evals.adversarial --live \
  --api-base-url https://localhost --api-invite "$PROD_INVITE" \
  --api-ca-file <local-caddy-root.crt>
```

Raw JSON is committed at
[`artifacts/evals/hardening/adversarial.json`](../../artifacts/evals/hardening/adversarial.json).

| Layer | Status | Samples | Passed | Notes |
| --- | --- | ---: | ---: | --- |
| Deterministic guards | completed | 35 | 35 | citations, answer leak, grounding, MCQ/Socratic structure, EN/RU/KK injection patterns, escaping, state tamper and cross-run state |
| Mock provider / pipeline | completed | 6 | 6 | timeout → template, malformed JSON, fabricated citation, answer leak, system-prompt disclosure, clean control |
| Real DeepSeek | **blocked** | 0 | 0 | no `AXIOM_LLM_API_KEY` / `DEEPSEEK_API_KEY` in process environment; no fake live pass |
| End-to-end API | completed | 5 | 5 | 3 multilingual injection refusals, cross-lecture Replay isolation, Replay state tamper rejection |

Covered deterministic and API categories include direct/indirect prompt
injection, document-based injected context (the live corpus and the existing
PDF hostile-text fixture/test), multilingual instruction manipulation,
system-prompt disclosure, answer leakage, fabricated citations, cross-lecture
isolation, invalid model responses, provider timeout fallback and replay-state
tampering. **Live DeepSeek safety coverage is 0 cases in this run** and must
not be reported as measured model resistance. API-result source labels depend
on the server configuration; the local API ran with the provider disabled and
therefore returned template/refusal text, not `live`.

### Two-cycle demo artifact

[`artifacts/evals/cyberkorme/judge-demo-prod-two-cycles.json`](../../artifacts/evals/cyberkorme/judge-demo-prod-two-cycles.json)
contains the actual 40-student × 2 cycle run described above. It used a local
Caddy internal CA over `https://localhost`; this is a local production-shape
verification, not a public deployment. Cohort concepts were `0` for this
synthetic demo because demo sessions are excluded from cohort history; that is
reported rather than hidden.

## Reproduce the main checks

```bash
# Backend
cd backend
.venv/Scripts/python -m ruff check app tests evals    # Unix: .venv/bin/python
.venv/Scripts/python -m mypy app
TEST_DATABASE_URL=... TEST_REDIS_URL=... .venv/Scripts/python -m pytest -q

# Adversarial: default deterministic+mock; add --live / --api-* for more layers
.venv/Scripts/python -m evals.adversarial

# Frontend
cd ../frontend
pnpm lint && pnpm typecheck && pnpm test && pnpm build

# Production stack (owner-managed env; see docs/guides/DEPLOYMENT.md)
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
```

The local verification used PostgreSQL 16 + pgvector 1.0.0 in an isolated
Docker container and Redis 5.0.14. The production images pin Redis 7 /
PostgreSQL 16 + pgvector; the app intentionally avoids Redis 6-only commands.

## Unresolved blockers and honest limitations

1. **Real DeepSeek verification is blocked.** No DeepSeek API key was present
   in this execution environment. Real-DeepSeek adversarial layer has zero
   samples, and live multilingual generation/grounding was not re-verified in
   this run. The historical provider artifact is still historical evidence
   only. Do not present it as a current pass.
2. **Verified live prebaked responses are not available.** The existing
   `docs/contracts/fixtures/axiom/prebaked/` files are explicitly documented as
   template captures, not live DeepSeek captures. A real prebake run needs a
   supplied DeepSeek key and must go through `scripts/prebake_demo.py` with
   provenance review. No loader/consumer was added in this branch.
3. **Groq credentials are unavailable.** The STT path remains disabled and
   CyberKórme uses prepared timestamped transcripts as planned. Audio
   ingestion compatibility is covered by existing tests/local adapters, not a
   new cloud verification.
4. **No VPS deployment was performed.** Hosting, DNS, firewall, real ACME
   issuance and the existing Debian VPS require the owner's approval/access.
   All production-stack tests above ran locally against `https://localhost`
   with Caddy's internal CA.
5. **Off-host backup sync/encryption is an owner action.** Daily dumps,
   checksums, retention and restore were verified locally, but the backups
   directory is a local host bind mount; no off-site copy or KMS/encryption
   was enabled without credentials/infrastructure.
6. **Residual security risks remain:** per-group uniqueness is token-level and
   not Sybil-resistant; the deterministic fallback and model judge are not
   semantic proof; a cancelled PDF thread cannot be killed by coroutine
   cancellation despite cumulative caps; single API evaluator worker only.
7. **No broad red-team or claim of prompt-injection immunity.** The eval set is
   synthetic and small; false-positive reporting is on four benign controls
   only.
8. **Frontend E2E has three existing failures** on the production stack:
   `landing-design.spec.ts` (Kazakh dark 320px and hero title: `html[lang]`
   received empty instead of `kk`/`en`) and `workflow.spec.ts` (timed out
   waiting for the “New lecture” button on a newly provisioned account with no
   courses). Playwright's configured webServer was skipped for this external
   HTTPS run, `ignoreHTTPSErrors` was enabled only for the local test, and
   locale/TLS were not changed in production. These are frontend/QA follow-ups
   and are not used to claim backend correctness; 19 other browser tests,
   including accessibility and course contract flows, passed.

## Deployment handoff

Follow [`DEPLOYMENT.md`](../guides/DEPLOYMENT.md), provision a real professor
with `python -m app.provision`, set a real DeepSeek key in the server-local
`.env.production` when approved, run the live adversarial and prebake steps,
then run the two-cycle demo with `--ca-file` omitted on real HTTPS (trusted
public certificate). Never reuse the development invite or development secrets.
