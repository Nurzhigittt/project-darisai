# Security and privacy model

This document began as the Phase 0/1 control description. The CyberKórme
update at the end records the current demo, Replay, AI and group-privacy
controls; where earlier paragraphs still say "future" or "Phase 1", the
update and `API_CONTRACTS.md` take precedence.

## 1. Threat model

| Threat | Assets | Mitigation | Residual risk |
| --- | --- | --- | --- |
| Token forgery | Join code, live signals | HMAC-SHA256 over scoped payload; constant-time compare; expiry; signature tests | Secret compromise breaks all tokens; rotate both secrets |
| Token theft | Student participation | Short Signal Token TTL, lecture binding, no URL exposure, TLS assumed in deployment | Bearer token can be replayed until expiry; possession is pseudonymous identity |
| Cross-lecture access | Lecture data | Token `lecture_id` claim, DB ownership checks, WS `lecture_id` equality, Pub/Sub channels | A compromised signing secret could mint cross-lecture tokens |
| Professor takeover | Lecture control | Invite hashing, JWT signature/issuer/audience/expiry, ownership lookup, rate-limited login | No MFA or refresh-token revocation in Phase 1 |
| Signal spam | Ripple integrity | 15 s cooldown, per-connection token bucket, idempotency, size limits, keyed IP join limits | Many tokens/devices can still signal; no human identity verification |
| Duplicate/replay | Metrics | Atomic Lua idempotency `(token_hash, client_seq)`, 1 h retention, duplicate ack | A new sequence can submit again after cooldown by design |
| Stale offline signals | Ripple accuracy | 30 s `client_ts_ms` bound, explicit `stale_signal`, bounded local queue | Device clock skew is not fully controllable |
| WS flood / DoS | Availability | Hello deadline, max message size, rate limit, idle timeout, capped connections per process | No global L3/L7 DDoS protection in local setup |
| Redis memory growth | Availability | TTLs on all keys, bounded cooldown/idempotency, flush of buckets | Very large lectures can still increase ZSET/window memory |
| Log leakage | Privacy | JSON formatter allowlist; no bodies/cookies/headers/IPs/tokens; access log disabled | Exceptions may include internal query text; review logs before sharing |
| Browser storage access | Local history | IndexedDB same-origin isolation; no API history upload | XSS or a compromised dependency could read local tokens |
| CSRF | Professor actions | Bearer token in Authorization header, not cookie; CORS allowlist | XSS remains a stronger threat |
| Prompt injection (future) | Axiom output | Transcript treated as untrusted; strict schema; citation/grounding/answer-leak checks; template fallback | No model is called in Phase 1; validators reduce rather than eliminate error |
| Hallucination / overtrust (future) | Pedagogical safety | Citations, groundedness threshold, teacher approval default, refusal/template paths | Retrieval-grounded output can still be wrong; supervision required |
| Secret in repository | All | `.gitignore`, `.env.example` only, gitleaks in CI, production secret validation | Local environment files can still leak outside Git |
| Dependency compromise | Supply chain | Lockfiles, pinned versions, pnpm supply-chain policy, CI audits | No formal SBOM/signing in Phase 1 |

## 2. Credential lifecycle

### Professor

1. Development seed stores only `HMAC-SHA256(TOKEN_SIGNING_SECRET, normalized invite)`.
2. Login compares the digest and issues an HS256 JWT:
   - `sub` professor UUID, `role=professor`, `typ=professor_access`.
   - `iss` and `aud` required.
   - 12-hour default expiry.
3. REST dependencies and the WebSocket hello verify signature, claims, expiry and ownership.
4. The browser holds the JWT in `localStorage`; logout clears it. Expiry returns the user to login.

**Limitation:** no refresh-token rotation, server-side revocation, MFA or device management.

### Student Signal Token

1. `POST /join` generates a 128-bit random token ID inside an HMAC-signed payload.
2. Claims: `scp=signal`, `lid`, `iat`, `exp`, `jti`.
3. Redis stores only `sha256(token)` with metadata and a 4-hour TTL.
4. WebSocket hello verifies the HMAC, expiry, scope, lecture, then checks the Redis hash exists.
5. Tokens are never placed in URLs or logged.

### Student Replay Token

1. Independently signed `scp=replay`, 24-hour TTL.
2. Stateless; not stored in PostgreSQL.
3. Cannot validate as a Signal Token or authorize the student WebSocket.
4. Reserved for future replay endpoints; no endpoint accepts it yet.

### Session and local persistence

- IndexedDB holds the raw temporary credentials, lecture metadata, confirmed offsets and pending bounded signals.
- A server acknowledgement is required before a signal enters confirmed history.
- Pending offline signals older than 30 seconds are removed and never submitted.
- Clearing browser data removes all of this.

## 3. Authentication and authorization boundaries

| Boundary | Rule |
| --- | --- |
| REST professor routes | Bearer JWT + `lecture.professor_id` or `course.professor_id` |
| WS student | Signal scope + Redis hash + exact lecture ID |
| WS professor | JWT + lecture ownership |
| Lecture control | `VALID_TRANSITIONS` + owner check; terminal `ended` |
| Cross-lecture | Token lecture and envelope lecture must match connection |
| Redis Pub/Sub | Server-only channels; no client subscribe API |
| Privacy manifest | Public, schema-derived, no values or secrets |
| Status/metrics | Public operational data; no tokens, lectures or stable student IDs |

## 4. Rate limiting and abuse controls

- `/join`: keyed HMAC of IP + UTC date, 300/min default (classroom NAT consideration), 60 s Redis TTL.
- `/auth/professor`: keyed HMAC of IP + date, 10/min default.
- WebSocket: 10 messages/s with burst 20 per connection; close 4429.
- Signal: one accepted signal per 15 s per token.
- WS: hello within 3 s, 4 KB message cap, 75 s idle timeout.
- No permanent IP or device identifier is stored.
- Join-code rotation UI is deferred; six characters are human-friendly but not a strong secret.

## 5. Privacy manifest semantics

`GET /api/v1/privacy/manifest` is generated from `information_schema` at request time. It lists:

- actual tables and columns;
- purposes;
- `not_collected`;
- temporary credential policies;
- retention;
- limitations;
- verification steps;
- allowlisted personal fields (`professors.name` only).

It fails closed if the schema violates the allowlist. It describes schema-level storage, not a legal certification. The UI renders this manifest on `/privacy`.

## 6. Data flow

```mermaid
flowchart LR
  Browser["Student browser<br/>raw tokens + local history"] -->|hello token| API
  API -->|SHA-256 hash| Redis
  API -->|aggregate buckets, clusters| PostgreSQL
  Redis -->|temporary windows| API
  API -->|aggregate ripple| Professor
  Browser -.->|never uploaded in Phase 1| PostgreSQL
```

- No audio is ingested or stored.
- No third-party analytics, advertising or LLM provider is called in Phase 1.
- The IP is used transiently for keyed rate limiting and never logged or stored in PostgreSQL.

## 7. Secure configuration

- Production startup requires HTTPS `APP_BASE_URL`, strong secrets, `AUTO_SEED=false` and no example JWT values.
- CORS and WS origins must be configured explicitly.
- Docker containers run as non-root.
- Secrets come from environment variables; `.env` is ignored by Git.
- CI runs gitleaks, Ruff, mypy, tests, contract drift, frontend checks and Playwright.

## 8. Known security/privacy limitations

1. Bearer tokens are pseudonymous credentials, not proof of a unique human.
2. Multi-browser/multi-device participation cannot be deduplicated.
3. No MFA, refresh-token rotation or JWT revocation list.
4. No global DDoS protection, WAF or managed Redis/PostgreSQL hardening is included.
5. No formal penetration test, threat-model sign-off or manual screen-reader audit has been completed.
6. Prompt-injection defenses are interfaces and documented design, not implemented LLM behavior.
7. Container images were first executed on 12 December 2026: the `api` and `worker` images were built and run under Docker Compose on a development machine, with the worker running as the non-root `daris` user (`BUILD_LOG.md`, "Stage 2 part 1"). The `web` image was not rebuilt in that run, there is no permanent hosting yet (see `DEPLOYMENT.md`), and remote CI has not run for the unpushed `feat/materials-pipeline` branch; see the handover.
8. Service-worker caching is intentionally limited to the app shell; API responses and credentials are never cached.

## P2 completion controls

- Canonical concepts/decision history store aggregate metadata and professor decisions only; no student identity or dialogue.
- Handoff links store SHA-256 hashes, enforce expiry/revocation, revoke older links on republish/edit/reject, count redemptions and rate-limit the public redeem route.
- Insight decisions are append-only audit rows; content hashes are for integrity, not content storage.
- Demo lectures require an owned `demo_sessions` row and `is_demo=true`; reset/delete cannot touch real lectures. Expiry cleanup is scoped to the professor.
- Autonomy is locked by default; whitelisting requires explicit professor action plus 30-day observation, 5 approvals, at most 2 rejections and 5 decisions. No automatic publication path bypasses approval.
- Cohort structural gaps are labeled `synthetic`, `observed` or `mixed`; synthetic seed rows are not presented as real institutional history.
- All new queries are parameterized and ownership-scoped.
- Remaining risks: signed Replay state is replayable until expiry except the single-use nonce; a Replay Token is pseudonymous, not a unique person; provider retention is outside backend control.

## Lecture materials (PDF)

Professors can upload PDF lecture materials (Stage 2 part 1; design in [`MATERIALS_PIPELINE.md`](MATERIALS_PIPELINE.md) §10). What is kept, for how long, and where it goes:

- **Original file.** Stored as `{uuid}.bin` under `MATERIALS_DIR` (directory mode `0700`, file mode `0600`) and never served by any endpoint. The worker's retention sweep (every 15 minutes) deletes it **24 hours after processing completes** (`MATERIALS_ORIGINAL_RETENTION_HOURS`) or **168 hours after it fails** (`MATERIALS_FAILED_RETENTION_HOURS`), which leaves the professor time to retry. The material row stays, with `original_available = false`.
- **Fragments.** The extracted page text (chunks of at most 900 characters, never across a page) and its embeddings are kept **until the professor deletes the material or the lecture is deleted**. Both deletions remove the fragments in the database (`ON DELETE CASCADE`). The optional age limit `MATERIALS_FRAGMENT_RETENTION_DAYS` is off (`0`) by default.
- **Nothing leaves the machine during PDF processing.** Parsing (pypdf), chunking and embedding (local ONNX e5) all run in the worker process. The pipeline's only network access is the one-time download of the embedding model from Hugging Face, and that request carries no material data. Retrieved PDF fragments reach an LLM later, inside a Replay or GapCards turn, as part of the at most `AXIOM_MAX_CONTEXT_CHARS` (12,000) characters of context. They reach a third party only if a cloud LLM provider is configured.
- **Access.** Only the owning professor can list, read, retry or delete a material. Students see quotes of at most 200 characters inside citations, labelled `PDF · p. N`, never the file name. PDF text is untrusted LLM input, exactly like transcripts: it is HTML-escaped inside prompts.
- **Logs and metrics** carry material ids, steps, attempts, codes and durations, never file names or PDF text. A test with a sentinel file name asserts this.

Still open (slice S5): the privacy-manifest sections for materials, the external-services table, `DEPLOYMENT.md` (reverse-proxy limits) and the rest of this document's materials rewrite.

## CyberKórme security update (18 December 2026)

- **Demo session boundary.** A demo reset advances `lectures.session_epoch`.
  Signal tokens, Replay tokens, signed `mom1` moments and `sst1` Replay state
  carry that generation and are rejected after a reset. The server closes old
  student sockets with 4401, revokes registered Signal-token hashes and purges
  every lecture-scoped Redis key (counts, windows, cooldown/idempotency,
  per-group sets, cached Ripple and budget keys). A Redis Lua epoch guard also
  rejects an in-flight old-run signal that races a reset. Demo expiry is
  enforced at preview, join, WS hello/signal, professor control and every
  Replay/GapCards path; token TTLs are clamped to the demo expiry with one
  second of integer-timestamp headroom. Delete/cleanup removes an empty
  synthetic demo course as well as lecture-owned rows.
- **Replay closure.** `replay_closes_at` is checked on every Replay/GapCards
  request, not only at token issuance. A late join never receives a usable
  Replay credential.
- **Request/admission bounds.** Non-upload requests are streamed through a
  small body cap (default 64 KiB; audio uses the STT file cap plus 1 MiB
  multipart overhead) before handler parsing. WS handshakes have global,
  per-IP and per-token caps. Join preview shares the join IP limiter. Replay
  offsets are capped at 24 hours. PDF extraction has cumulative character and
  wall-time limits in addition to the page cap and per-page stall watchdog.
- **Production config.** Production requires HTTPS `APP_BASE_URL`, explicit
  HTTPS CORS/WS origins, `wss://.../ws` for `PUBLIC_WS_URL`, `AUTO_SEED=false`,
  and three distinct high-entropy app secrets. Compose production uses
  separate `PROD_*` variables, private DB/Redis, authenticated Redis and an
  operator-only professor provisioning/rotation CLI. See
  `docs/guides/DEPLOYMENT.md` and `docs/guides/ROLLBACK.md`.
- **AI truthfulness.** `source=live` requires a real provider call.
  Deterministic refusals and computed Replay recaps are `template`; a
  citation no longer overwrites a failed groundedness score. Provider outage
  or invalid output falls back to a quote-based deterministic `template` with
  `fallback_used=true`; there is no implicit cross-provider switch and no
  template text is labelled `live`. Groundedness remains fallible and is not
  proof of truth.

### Residual risks that remain explicit

1. A student can still mint multiple token hashes by joining repeatedly. The
   per-group "at least 3 unique tokens" visibility threshold is **not**
   Sybil-resistant and does not prove three people were present. Group labels
   and per-group counts must be described as token-level aggregates, not
   attendance or unique-person facts.
2. The optional LLM groundedness judge is itself a model and can be wrong or
   manipulated. With judges disabled, token-overlap groundedness may abstain
   on cross-lingual responses.
3. A cancelled `asyncio.to_thread` PDF extraction cannot kill the worker
   thread; cumulative caps stop further pages but a single pathological page
   remains a residual resource risk until extraction is moved to a killable
   subprocess.
4. Bearer tokens are pseudonymous capabilities, not proof of a unique person.
   There is no MFA, JWT revocation list, WAF or formal penetration test.
5. Live-provider safety evidence is a small synthetic sample, not an immunity
   or zero-hallucination guarantee.
