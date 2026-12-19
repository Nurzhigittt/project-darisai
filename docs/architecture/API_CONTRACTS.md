# API contracts

The primary source of truth is Pydantic. Committed artifacts:

- [`contracts/openapi.json`](../contracts/openapi.json)
- [`contracts/ws-events.schema.json`](../contracts/ws-events.schema.json)
- [`contracts/fixtures/`](../contracts/fixtures/)
- [`../frontend/src/lib/api/types.gen.ts`](../../frontend/src/lib/api/types.gen.ts)

Regenerate with `make contracts`. CI fails if the committed generated files drift.

## REST

Base URL: `http://<api-host>:8000/api/v1` locally. JSON UTF-8. IDs are UUID v4. Lecture time is `offset_ms` (integer, server clock, excluding pauses). Calendar time is ISO-8601 UTC.

### Authentication

Professor endpoints use `Authorization: Bearer <JWT>`. Replay and GapCards use `X-Replay-Token`; a Signal Token must not authorize them. Temporary credentials are never placed in query strings.

### Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | public | Process liveness only |
| GET | `/ready` | public | PostgreSQL + Redis dependency check; 503 if unavailable |
| GET | `/api/v1/status` | public | Factual component status, connection count, process counters and limits |
| GET | `/api/v1/metrics` | public | Prometheus text metrics |
| GET | `/api/v1/privacy/manifest` | public | Manifest generated from the live schema |
| POST | `/api/v1/auth/professor` | public | `{invite_code}` → professor JWT |
| GET | `/api/v1/courses` | professor | Owned courses |
| POST | `/api/v1/courses` | professor | Create/idempotently get a course |
| POST | `/api/v1/lectures` | professor | Create lecture; returns join code and join URL |
| GET | `/api/v1/lectures` | professor | Owned lectures |
| GET | `/api/v1/lectures/{id}` | professor | Owned lecture detail |
| DELETE | `/api/v1/lectures/{id}` | professor | Permanently delete an `ended` lecture and its data; 409 `LECTURE_NOT_ENDED` otherwise |
| POST | `/api/v1/lectures/{id}/control` | professor | `start`, `pause`, `resume`, `end` |
| GET | `/api/v1/lectures/{id}/heatmap` | professor | Minute aggregates and clusters |
| GET | `/api/v1/lectures/{id}/summary` | professor | Factual post-lecture aggregate summary |
| GET | `/api/v1/join/{code}/preview` | public | Validate a code and preview a lecture |
| POST | `/api/v1/join` | public | Anonymous join; Signal + Replay tokens |
| GET | `/api/v1/student/lectures/{id}/availability` | public | `{lecture_id, available}`; one lecture per call, rate limited. A device erases its copy only on `available: false` |
| POST | `/api/v1/lectures/{id}/transcript/import` | professor | Timestamped JSON transcript import; idempotent segments |
| POST | `/api/v1/lectures/{id}/audio-chunks` | professor | Multipart audio chunk → Whisper-compatible STT |
| GET | `/api/v1/lectures/{id}/transcript` | professor | Owned transcript, embedding counts and latest run |
| POST | `/api/v1/lectures/{lecture_id}/materials` | professor | Multipart upload of a lecture file (PDF); `202` + `MaterialOut`, `200` for bytes already submitted |
| GET | `/api/v1/lectures/{lecture_id}/materials` | professor | Materials of an owned lecture, newest first, plus a `worker` indicator |
| GET | `/api/v1/materials/{material_id}` | professor | One owned material; the client polls this |
| POST | `/api/v1/materials/{material_id}/retry` | professor | Re-queue a failed material (`restart` also re-runs a completed one) |
| DELETE | `/api/v1/materials/{material_id}` | professor | Remove the material, its fragments and its stored original |
| POST | `/api/v1/replay/start` | Replay Token | Signed replay moments from flagged offsets |
| POST | `/api/v1/replay/turn` | Replay Token | Stateless Socratic turn with signed state |
| POST | `/api/v1/gapcards/generate` | Replay Token | Grounded review cards from signed moments |
| POST | `/api/v1/lectures/{id}/insights/generate` | professor | BriefNext/Handoff → P2 `pending_approval` |
| GET | `/api/v1/lectures/{id}/insights/{insight_id}/decisions` | professor | Immutable decision history |
| POST | `/api/v1/lectures/{id}/insights/{insight_id}/handoff/revoke` | professor | Revoke active Handoff links |
| GET | `/api/v1/lectures/{id}/concept-autonomy` | professor | Concept autonomy policy and eligibility |
| PUT | `/api/v1/lectures/{id}/concept-autonomy/{concept_id}` | professor | Explicit lock/whitelist decision |
| GET | `/api/v1/courses/{id}/cohort-memory` | professor | Cohort metrics and structural gaps |
| GET | `/api/v1/demo/scenarios` | professor | Synthetic scenarios |
| POST | `/api/v1/demo/lectures` | professor | Create isolated synthetic demo |
| POST | `/api/v1/demo/lectures/{id}/reset` | professor | Reset signals/clusters/insights |
| DELETE | `/api/v1/demo/lectures/{id}` | professor | Delete isolated demo |
| POST | `/api/v1/demo/cleanup` | professor | Delete expired demos |

### Key request/response shapes

```json
POST /api/v1/lectures
{
  "course_id": "9c2e1acc-d484-4dee-b8d8-af043e88b0f7",
  "title": "Signals and Bernoulli",
  "language": "en"
}
→ 201
{
  "lecture_id": "c2a7e1d4-5b0f-4e63-a1c9-7d3f2b8e4a50",
  "join_code": "MRYA6R",
  "join_url": "https://app.example/join/MRYA6R",
  "status": "scheduled",
  "offset_ms": 0
}
```

```json
POST /api/v1/join
{ "join_code": "MRYA6R" }
→ 200
{
  "signal_token": "daris1.signal.<payload>.<signature>",
  "replay_token": "daris1.replay.<payload>.<signature>",
  "lecture": {
    "id": "c2a7e1d4-5b0f-4e63-a1c9-7d3f2b8e4a50",
    "title": "Signals and Bernoulli",
    "status": "live",
    "language": "en"
  },
  "ws_url": "wss://api.example/ws",
  "offset_ms": 251340,
  "signal_cooldown_ms": 15000,
  "signal_token_expires_at": "2026-11-25T20:24:11Z",
  "replay_token_expires_at": "2026-11-26T16:24:11Z"
}
```

```json
POST /api/v1/lectures/{id}/control
{ "action": "pause" }
→ 200
{
  "lecture_id": "c2a7e1d4-5b0f-4e63-a1c9-7d3f2b8e4a50",
  "status": "paused",
  "started_at": "2026-11-25T16:20:00Z",
  "ended_at": null,
  "offset_ms": 251340
}
```

### Error format

Every REST error:

```json
{
  "error": {
    "code": "LECTURE_NOT_LIVE",
    "message": "This lecture has ended. Ask your professor for a new join code.",
    "request_id": "5d2d..."
  }
}
```

Codes: `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `INVALID_TRANSITION` 409, `LECTURE_NOT_LIVE` 409, `VALIDATION_FAILED` 422, `RATE_LIMITED` 429, `SERVICE_UNAVAILABLE` 503, `INTERNAL` 500. Validation errors list field paths but never echo submitted values.

## WebSocket

Endpoint: `/ws`. Credentials travel **inside the first hello payload**, never in the URL. Every message is one JSON envelope:

```ts
type Envelope<T> = {
  v: 1;
  type: string;
  msg_id: string;     // UUID generated by sender
  ts: string;         // ISO-8601 UTC
  lecture_id: string; // must match the authenticated lecture
  payload: T;
};
```

### Handshake

1. Open `wss://.../ws` with an allowed browser Origin.
2. Send `hello` within 3 seconds.
3. Student hello: `{role:"student", signal_token:"daris1.signal...."}`.
4. Professor hello: `{role:"professor", access_token:"<JWT>"}`.
5. Server sends `hello_ok` with offset, lecture status, cooldown, role and replay availability.
6. Professor additionally receives the current `ripple_update` snapshot.

### Events

| Direction | Type | Payload |
| --- | --- | --- |
| C→S | `hello` | `{role:"student",signal_token}` or `{role:"professor",access_token}` |
| S→C | `hello_ok` | `{offset_ms, lecture_status, signal_cooldown_ms, connecting_role, replay_scope_available, server_time}` |
| C→S | `student_signal` | `{client_seq, kind:"lost", client_ts_ms?}` |
| S→C | `signal_ack` | `{client_seq, accepted, offset_ms, reason?, retry_after_ms?, duplicate}` |
| S→C | `ripple_update` | `{ripple_seq, offset_ms, intensity, state, availability, status_label, cluster?, active_participants, unique_in_window, threshold, window_ms}` |
| C→S | `lecture_control` | `{action:"start"|"pause"|"resume"|"end"}` (professor) |
| S→C | `lecture_state` | `{status:"live"|"paused"|"ended", offset_ms}` |
| Both | `ping` / `pong` | `{}` |
| S→C | `error` | `{code, message, retryable}` |

`ripple_update.state` is exactly `connected | rising | cluster | recovering`. Additive status fields prevent silence from being interpreted as understanding. Aggregate counts are provided for the professor UI's optional details; no token hashes are sent.

### Close codes

| Code | Meaning |
| --- | --- |
| 4401 | Unauthorized / invalid hello |
| 4403 | Origin not allowed |
| 4408 | Hello timeout |
| 4409 | Lecture ended |
| 4429 | WebSocket rate limit |
| 1008 | Invalid message schema |
| 1009 | Message too large |
| 1001 | Server shutdown / heartbeat timeout |

### Limits

- Incoming message limit: 4096 bytes (configurable; documented deviation from the PDF's 1 KB).
- Per-connection rate: 10 messages/s with burst 20.
- Heartbeat: server ping every 20 s; idle timeout 75 s.
- Ripple broadcast: 500 ms minimum spacing; sent on state change, intensity delta ≥ 0.02, or unique-window change.
- Signals: 15 s server cooldown; 30 s maximum offline queue age.

### Idempotency

The server computes a SHA-256 Signal Token hash and atomically checks `(token_hash, client_seq)` before cooldown. A duplicate returns `accepted=false, duplicate=true` and is not counted again. This survives reconnects because the key lives for one hour.

### Contract fixtures

| Fixture | Purpose |
| --- | --- |
| `ws-hello-student.json` | student handshake |
| `ws-hello-professor.json` | professor handshake |
| `ws-hello-ok.json` | successful handshake |
| `ws-student-signal.json` | signal |
| `ws-signal-ack.json` | acknowledgement |
| `ws-ripple-update.json` | cluster update |
| `ws-lecture-state.json` | pause state |
| `ws-error.json` | error |
| `rest-*.json` | auth, lecture, join, heatmap examples |

Fixtures contain placeholder credentials, not usable secrets.

## P2 completion notes

- Insight decisions are append-only; `GET .../decisions` returns action, status transition, reason and timestamp. It does not expose professor IDs or content hashes to students.
- Handoff publication revokes prior active links; redeem is rate-limited per IP, expiry/revocation are enforced, and `revoke` is professor-only.
- Cohort `structural_gaps` carries `provenance`. The API returns only `observed` gaps (`cohort_stats.synthetic = false`) and excludes demo-session lectures from cohort aggregates; the `synthetic` and `mixed` enum values are kept for contract stability and are never emitted.
- Autonomy defaults to `locked`; whitelist returns `AUTONOMY_NOT_ELIGIBLE` until the 30-day/approval/rejection/decision thresholds are met. No automatic publication path exists.
- Demo endpoints only operate on `is_demo=true` lectures with an owned `demo_sessions` row.

## Axiom (P3)

- Full source of truth: `backend/app/schemas/axiom.py`, plus `InsightOut` from P2.
- Examples: [`contracts/fixtures/axiom/`](../contracts/fixtures/axiom/).
- Transcript import: professor-only, 1..400 segments by runtime config, max 8,000 chars each, `end_ms >= start_ms`.
- Audio: multipart `file`, `chunk_index`, `start_ms`, `mime_type`; max 25 MiB; `completed` means transcription and persistence finished.
- Replay start: 1..20 offsets, 20 s dedupe, lecture must be ended with a transcript.
- Replay turn: `state_token` is required after the first turn; request `history` is bounded and untrusted.
- GapCards: 1..20 signed moments; max 10 unique cards returned.
- Intelligence: professor-only, ended lecture with a persisted cluster; result enters `pending_approval`.
- AI errors use the normal error envelope: `TRANSCRIPT_REQUIRED`, `LECTURE_NOT_ENDED`, `REPLAY_STATE_INVALID`, `REPLAY_STATE_EXPIRED`, `REPLAY_COMPLETE`, `AI_BUDGET_EXHAUSTED`, `STT_NOT_CONFIGURED`.

Replay/GapCards require `X-Replay-Token`. No AI endpoint accepts a Signal Token.

## Materials (Stage 2 part 1: PDF)

Source of truth: `backend/app/api/v1/materials.py`, `backend/app/schemas/materials.py`, `backend/app/api/upload_guard.py`. Design: [`MATERIALS_PIPELINE.md`](MATERIALS_PIPELINE.md) §9. All five endpoints require a professor bearer token and act only on materials of lectures the professor owns; a foreign or unknown id answers `404 NOT_FOUND`. Students never call them.

| Method and path | Request | Success |
| --- | --- | --- |
| `POST /api/v1/lectures/{lecture_id}/materials` | multipart: `file` (required), `language` (`ru\|kk\|en`, optional, default = lecture language), `offset_ms` (audio only, default 0) | `202` + `MaterialOut` for a new material; `200` + the existing `MaterialOut` when the same bytes were already submitted to this lecture (a `failed` one is re-queued) |
| `GET /api/v1/lectures/{lecture_id}/materials` | — | `200` `{materials: MaterialOut[], worker: "ok" \| "unavailable"}` |
| `GET /api/v1/materials/{material_id}` | — | `200` `MaterialOut` |
| `POST /api/v1/materials/{material_id}/retry` | JSON body `{"restart": false}` (send `{}` for the default; a request without a JSON body is rejected with `422`) | `202` `MaterialOut` |
| `DELETE /api/v1/materials/{material_id}` | — | `204` |

`MaterialOut`: `id` (also the task id), `lecture_id`, `kind` (`audio|pdf`), `status` (`uploaded|processing|completed|failed`), `step` (`probe|extract|index|finalize` or null), `filename`, `mime_type`, `size_bytes`, `language`, `offset_ms`, `duration_ms`, `page_count`, `fragment_count`, `degraded`, `progress` (`{unit, done, total}` or null), `warnings` (`[{code, pages}]`), `error_code`, `retrying` (still `processing` with an error recorded), `original_available`, `created_at`, `updated_at`, `finished_at`. The stored original is never served by any endpoint.

**Upload guard.** An ASGI guard in front of `POST /api/v1/lectures/{lecture_id}/materials` checks the headers before any body byte is read, in this order: bearer token (`401 UNAUTHORIZED`), `Content-Length` present (`411 LENGTH_REQUIRED`) and numeric (`400 BAD_REQUEST`), declared length not above the largest accepted file plus 1 MiB of multipart overhead (`413 MATERIAL_TOO_LARGE`; the PDF limit is `MATERIALS_PDF_MAX_BYTES`, 50 MiB), then the per-professor upload limit (`429 RATE_LIMITED` with `Retry-After: 3600`; `RATE_LIMIT_UPLOAD_PER_HOUR`, 30). Its rejections carry CORS headers and a `request_id` like any other error. A reverse proxy must forward `Content-Length` rather than re-chunk the body.

**Request error codes** (same `{"error": {...}}` envelope): `NOT_FOUND` 404; `UNSUPPORTED_MATERIAL` 415 (the sniffed bytes are not a PDF; audio is also refused until the audio extractor exists); `MATERIAL_TOO_LARGE` 413 (also enforced while the file is stored); `MATERIAL_EMPTY` 422; `INVALID_OFFSET` 422 (negative, or set on a non-audio file); `UNSUPPORTED_LANGUAGE` 422; `LECTURE_MATERIAL_LIMIT` 409 (`MATERIALS_MAX_PER_LECTURE`, 20); `MATERIAL_NOT_RETRYABLE` 409; `ORIGINAL_PURGED` 409 (the retention sweep already deleted the original); plus the guard codes above.

**Codes recorded on a material** (`error_code`): `PDF_UNREADABLE`, `PDF_ENCRYPTED` (a password other than the empty one is needed), `PDF_TOO_MANY_PAGES` (`MATERIALS_PDF_MAX_PAGES`, 500), `PDF_NO_TEXT` (no extractable text, for example a scan), `ORIGINAL_MISSING`, `PROCESSING_ERROR` (unclassified, retried with backoff up to `MATERIALS_MAX_ATTEMPTS` = 4), `PROCESSING_STALLED` (no progress for `MATERIALS_STALL_SECONDS`, 900), `PROCESSING_CRASHED` (the lease of the last allowed attempt expired and no other code was recorded). **Warnings**: `PDF_EMPTY_PAGES`, `PDF_UNREADABLE_PAGES` (each with `pages`), `EMBEDDINGS_UNAVAILABLE` (stored with `degraded = true`; lexical retrieval only).

**Citation union.** `SocraticTurn`, `ReplayRecap` and `GapCardBack` citations are a union discriminated by `kind`:

```text
{ "kind": "transcript", "segment_id": "…", "start_ms": 61000, "end_ms": 68000, "quote": "…" }
{ "kind": "document", "segment_id": "…", "material_id": "…", "page": 3, "quote": "…" }
```

`quote` is 1–200 characters and must appear verbatim (after normalization) in the cited fragment. The server verifies every citation against the stored fragment: a document citation whose `page` or `material_id` does not match, or that cites a fragment of another lecture, is rejected, never corrected. A stored citation without `kind` is read as `transcript`, so payloads written before documents existed stay valid. BriefNext and Handoff insights stay transcript-only (`TranscriptCitation`). Students see a document citation as `PDF · p. N`, never the file name. A lecture with only PDF materials still cannot be replayed: Replay start answers `409 TRANSCRIPT_REQUIRED` until a transcript exists.

## Change policy

After the Phase 0/1 baseline, prefer additive changes with optional fields. Regenerate artifacts rather than hand-editing generated TypeScript. Breaking changes require an explicit ADR and coordinated frontend update.

## CyberKórme hardening (18 December 2026)

These additions close the demo-isolation and AI-truthfulness gaps identified in
[`CYBERKORME_AUDIT.md`](../reports/CYBERKORME_AUDIT.md):

- **Demo expiry is an access boundary.** Preview returns `joinable=false` and a
  demo-specific message after `demo_sessions.expires_at`; join, WS hello,
  student signals, professor control and all Replay/GapCards paths answer
  `410 DEMO_EXPIRED`. Signal and Replay token expiry is clamped to the demo
  expiry. Expired demos are removed by `POST /api/v1/demo/cleanup`.
- **Reset invalidates capabilities.** `POST /api/v1/demo/lectures/{id}/reset`
  increments a persistent `lectures.session_epoch`, rejects old Signal tokens,
  old Replay/excerpts/turn/GapCards tokens, old signed `mom1`/`sst1` state,
  clears every lecture-scoped Redis key (totals, windows, cooldowns, groups,
  Ripple cache/engine, budgets) and closes old student sockets. New joins are
  required for the next run; the transcript and demo-course setup stay. Group
  aggregate counters are zeroed. `DELETE`/cleanup also close sockets, purge
  keys and remove an empty synthetic demo course.
- **Replay closure is enforced server-side.** `replay_closes_at` is checked by
  `/replay/start`, `/replay/excerpts`, `/replay/turn` and
  `/gapcards/generate` before work or budget consumption; a closed review
  answers `410 REPLAY_CLOSED`. Joins during a lecture whose close time already
  passed receive an already-expired replay credential (not a usable one).
- **Request bodies are bounded.** Non-upload JSON/body requests are capped by
  `REQUEST_BODY_MAX_BYTES` (default 65,536); audio chunks use the configured
  STT file limit plus 1 MiB multipart overhead. Excess declared or streamed
  bodies answer `413 REQUEST_TOO_LARGE` before handler parsing. Material
  uploads still pass through the bearer/length/hourly-limit guard before body
  bytes are read. Both guards follow `API_V1_PREFIX`.
- **WS admission is bounded.** `WS_MAX_CONNECTIONS`,
  `WS_MAX_CONNECTIONS_PER_IP` and `WS_MAX_CONNECTIONS_PER_TOKEN` limit
  admitted handshakes and active sockets. Excess connections close with 4429
  (or an error then 4429 for a token cap). Join preview now uses the same
  per-IP `/join` rate limiter.
- **Replay offsets are bounded.** Start and excerpt offsets must be between 0
  and `86_400_000` ms; larger values fail validation instead of reaching SQL.
- **PDF extraction is bounded in total work.** `MATERIALS_PDF_MAX_EXTRACTED_CHARS`
  (default 1,500,000) and `MATERIALS_PDF_MAX_EXTRACTION_SECONDS` (default 120)
  add cumulative limits to the existing page/stall checks. New material error
  codes: `PDF_TOO_LARGE_TEXT`, `PDF_EXTRACTION_TIMEOUT`.
- **Honest source labels and graceful fallback.** `source=live` is only
  returned for text produced by an actual provider call. When the provider is
  disabled, times out, returns invalid JSON, fails citation/leak/grounding
  validation, a deterministic quote-based template is returned with
  `source=template`, `fallback_used=true`, and a validation detail saying no
  live text was used. There is no automatic provider switch; `prebaked` is
  reserved for an actually loaded captured response (no loader is shipped by
  this branch). Deterministic safety refusals and computed transcript recaps
  are also `template`. For RU/KK/EN cross-lingual generation set
  `AXIOM_USE_LLM_JUDGES=true`; otherwise deterministic token-overlap
  groundedness may abstain and the template path is used.
- **Citations and grounding stay separate.** A valid citation proves
  attribution/existence, not entailment. A low groundedness score is no
  longer overwritten because a citation exists. HTML entities copied from the
  escaped prompt (`&#x27;`, `&amp;`, `&lt;`) are accepted and canonicalized
  back to the original quoted characters.

Existing clients need no breaking shape change: the new errors use the normal
error envelope and the new limits only reject requests outside their documented
bounds. Regenerate OpenAPI/TypeScript if any schema constraints change.
