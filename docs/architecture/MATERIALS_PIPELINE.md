# Materials Pipeline — Stage 2 design

| | |
|---|---|
| Status | **Accepted** on 10 December 2026. Implementation proceeds slice by slice (§13). |
| Date | 10 December 2026 |
| Roadmap | Stage 2 — Backend, Materials Pipeline & AI (items 2.1–2.13) |
| Decision record | [ADR-010](../adr/0010-materials-pipeline.md) |
| Branch | `feat/materials-pipeline` (stacked on `refactor/frontend-hooks`) |
| Revision | **Revision 1**, 10 December 2026: mechanics refined while planning S1+S2; calls C1–C15 unchanged (see below) |

**Approval record.** The project owner approved this design on 10 December 2026 ("Да") when asked
whether it is acceptable including call C5 (a PDF-only lecture still needs a transcript for Replay; no
free-form "ask the materials" box in Stage 2). Calls C1–C15 stand as written in §16; a later change to
any of them is a deliberate design change and updates this document and ADR-010 first.

**Revision 1 (10 December 2026).** While writing the implementation plan for S1 and S2
([`plans/2026-12-10-materials-pipeline-part-1-pdf.md`](../plans/2026-12-10-materials-pipeline-part-1-pdf.md))
two unknowns were checked with throwaway spikes and several mechanics were refined. **None of the calls
C1–C15 changes.** The sections below are corrected in place; this list says what moved and why:

1. **PDF library (§4, §7.4, R1).** pypdf 7.3.1 extracts Russian, Kazakh (all nine Kazakh-specific letters)
   and English text page by page from LibreOffice-generated PDFs, identical to `pdftotext`. AES-encrypted
   PDFs with an *empty user password* open only with `cryptography`, so the dependency is `pypdf[crypto]`.
   PDFs from other producers remain unverified (R1).
2. **Failure taxonomy (§7.3).** An unclassified exception in a step is transient (`PROCESSING_ERROR`). A
   step with no progress for `MATERIALS_STALL_SECONDS` (900) is aborted as permanent `PROCESSING_STALLED`;
   without this, a hung parser plus a live heartbeat leaves a material in `processing` forever.
3. **Fence and indexing (§7.2, §7.5).** The `Claim` object is the single place that writes worker-side
   state, each write fenced by `locked_by` (`worker_id/token`, fresh per claim). `Indexer.replace(claim,
   extraction)` checks the fence inside its transaction and records an `indexed` marker in the checkpoint,
   so a crash between index and finalize does not redo work.
4. **Worker concurrency (§7.2, Appendix A).** `MATERIALS_WORKER_CONCURRENCY` is dropped: one material per
   worker process, scale by replicas.
5. **Accepted kinds (§7.1).** The extractor registry decides: until S3 registers the audio extractor, an
   audio upload answers `415 UNSUPPORTED_MATERIAL`.
6. **Upload guard (§9).** Header based: authenticate, require `Content-Length` (`411 LENGTH_REQUIRED`),
   reject an oversized declared length (`413`) before the body is read, then rate-limit. Counting bytes
   while streaming is dropped (an HTTP server cuts a body at its declared length; `OriginalStore.write`
   keeps a ceiling anyway). A reverse proxy must preserve `Content-Length`; S5 documents it.
7. **Retrieval (§8).** Overflow is detected by loading `cap + 1` rows (no separate count) and increments
   `daris_retrieval_truncated_total`. The reader audit filters `TemporalRetriever` to transcripts at once;
   S2 widens it to both kinds.
8. **Insights and fixtures (§7.6, §12).** Insight citations are typed `TranscriptCitation` (C10).
   `engine._first_evidence` is dead code and is deleted. Test PDFs are four small LibreOffice-generated
   files committed under `backend/tests/fixtures/pdf/`; degenerate variants (corrupt, encrypted, blank,
   501 pages) are built at test time with pypdf.
9. **Slicing (§13).** Document-citation rendering and the tolerant reader for stored gap cards move from
   S6 into S2, because the citation union changes the contract the frontend compiles against. S6 keeps the
   upload panel, status polling and error-code messages.
10. **Observability (§11, F8).** The queue-depth gauge is computed in the API process; Prometheus metrics of
    an external worker process are not scraped in Stage 2 (logs carry the same facts).
11. **Lists (Appendix A, B).** Added `materials_stall_seconds`; removed `materials_worker_concurrency`;
    added the codes `PROCESSING_ERROR`, `PROCESSING_STALLED`, `LENGTH_REQUIRED` and
    `UNSUPPORTED_LANGUAGE` (already returned by transcript import and named in §7.1, but missing from the
    list).

**Implementation status** (updated by the slice that finishes it; "done" means verified, see
`BUILD_LOG.md`):

| Slice | Status |
|---|---|
| S1 Materials core | **Done** for the exit criteria, verified 12 December 2026 (`BUILD_LOG.md`, "Stage 2 part 1"): queue, lease, fence, retry, poison-pill, delete and ownership tests green on real PostgreSQL; the fence mutation check is caught; the worker image and the Compose `worker` service were built and run, processed a real PDF upload and stopped on SIGTERM with exit code 0. **Open:** a `docker compose stop` with an attempt in flight was not exercised (the stop was verified with an idle worker). Fixed after the final review on 13 December 2026 (`BUILD_LOG.md`, "Final review fixes"): `material_submitted` is now emitted; the Compose `worker` service sets `stop_grace_period: 75s`, longer than `MATERIALS_SHUTDOWN_GRACE_SECONDS` (60), and a stopping worker no longer claims a new material; fragments are inserted 500 rows per command, so indexing a large PDF no longer runs past the 10 s database command timeout |
| S2 PDF end to end | **Done** for the exit criteria, verified 12 December 2026: a PDF uploaded through the API is cited by page in a fake-LLM Replay turn; wrong-page, wrong-material and other-lecture citations are rejected (page-check mutation caught); fragments are documented in `DB_SCHEMA.md` and `API_CONTRACTS.md`; scale test 1,500 + 600 fragments well under its 2 s guard; the real e5 benchmark gives PDF paraphrase Recall@4 1.0 (dense and hybrid; `RETRIEVAL_BENCHMARK.md`). **Open:** PDFs from producers other than LibreOffice (R1, needs real professor PDFs); Playwright end-to-end not run; Prometheus metrics of the external worker are not scraped (F8, by design) |
| S3 Audio · S4 AI providers · S5 Privacy and retention · S6 Frontend · S7 End to end | Not started; each part gets its plan when it is reached |

Sections 1–4 were written for the person approving the design. Sections 5–15 are for whoever builds it
(including a future session that has lost this conversation), so they repeat what the code does today
and name the files involved. Anything marked **(my call)** is a decision taken on the project's behalf
and is listed again in [§16](#16-calls-to-confirm). Anything marked **(unverified)** could not be
exercised in the build sandbox and says why.

---

## 1. Outcome

A professor uploads a lecture recording and/or a PDF **once**. The API stores the file, answers
immediately with an identifier, and a separate worker process turns the file into **fragments**:
spoken segments with timestamps, or PDF text chunks with page numbers. Fragments are indexed with the
existing embedding and hybrid-retrieval stack. The professor sees one of four states per file —
`uploaded → processing → completed | failed` — with progress and a human-readable reason on failure.

Students then get Replay and GapCards answers grounded in those fragments. Every citation is checked
mechanically against the stored text before a student can see it: a *transcript* citation by time range
and verbatim quote, a *document* citation by material, page and verbatim quote. When evidence is missing
or cannot be verified, the student gets an explicit "not enough verified evidence" message, never an
unverified answer, and never a template answer dressed up as AI.

What the professor sees (sketch, final copy is EN/RU/KK in the dictionaries):

```
Lecture materials                                  Lecture 3 · Databases
┌──────────────────────────────────────────────────────────────────────┐
│  Drop an audio recording or a PDF here          [ Choose file ]       │
│  Language: [ Русский ▾ ]      Recording starts at: [ 00:00 ]          │
└──────────────────────────────────────────────────────────────────────┘
  lecture-3.mp3   Processing  ████████░░  6 of 9 parts
  slides.pdf      Completed   142 fragments · 2 pages without text
  scan-old.pdf    Failed      No text found — this looks like a scanned PDF   [Retry] [Delete]
```

What a student sees in a Replay turn: the existing time chip `[12:40] «quote»` for the lecture
recording, and `PDF · p. 12 «quote»` for a PDF. The label is generic on purpose (no file names reach
students, see §10).

## 2. Goals, non-goals, anti-goals

**Goals** (each maps to roadmap items, see §3):

1. One upload scenario for audio and PDF; no manual chunking by the user (2.2).
2. Background processing in a worker process, durable across crashes and restarts, with retries that
   never redo completed work (2.3, 2.10).
3. Timestamped transcripts from audio, page-numbered text from PDF, in one fragment format (2.4–2.6).
4. Per-lecture isolated hybrid retrieval over both kinds; correct, duplicate-free reprocessing (2.7, 2.8).
5. Verifiable citations for both kinds; insufficient-evidence message instead of an unverified answer (2.9).
6. DeepSeek as the primary cloud provider, Ollama as the local one, switchable by environment, with an
   honest "AI unavailable" state (2.1).
7. A written retention and privacy policy that the code actually enforces (2.11).
8. End-to-end tests of the full flow and of its failure modes (2.13); a ready-to-run kit for the RU/KK
   recordings check (2.12).

**Non-goals** (explicitly out of Stage 2):

- OCR for scanned PDFs, tables/figures understanding, PDF forms.
- Video processing (an MP4/WebM lecture recording is accepted and only its audio is used),
  live/streaming transcription, speaker diarization, translation.
- A free-form "ask the materials" question box. Materials feed Replay and GapCards (see call C5).
- Replacing PostgreSQL/pgvector, the ONNX embedding model, or the hybrid-retrieval algorithm itself.
- Object storage (S3) for originals; encryption at rest beyond what the volume provides.
- A generic workflow/DAG engine.

**Anti-goals** (a result that "works" but counts as failure):

- A citation shown to a student that was not verified against stored text.
- A template or canned answer presented as AI output.
- Part of a recording silently missing from a transcript that is reported as complete.
- Duplicate fragments after re-upload, retry or reprocess.
- A file name, transcript text or document text appearing in logs, metrics or error messages.
- Lecture text sent to a cloud provider the operator did not configure (no implicit cloud fallback).
- Anything resembling a student table or student identity column.

## 3. Where the project is today

| Item | Today | Stage 2 adds | Slice |
|---|---|---|---|
| 2.1 AI providers | **Partial.** `openai_compatible` (default base URL is DeepSeek) and `ollama` clients exist, env-driven. The preparatory step already removed the template fallback: no provider → `503 AI_UNAVAILABLE`, validation failure → honest refusal. | A named `deepseek` provider, optional *configured* fallback, circuit breaker, an AI component in `/status`; docs still describe the removed template fallback. | S4 |
| 2.2 Upload | **Missing.** Only `POST /lectures/{id}/audio-chunks`: the client cuts the audio, STT runs inside the request, no PDF, no file record. | `POST /lectures/{id}/materials` (multipart, any size within limits), file record, validation. | S1 |
| 2.3 Background | **Missing.** | Queue + worker process + task id. | S1 |
| 2.4 STT | **Partial.** Adapters return timestamped segments; the client supplies each chunk's offset. | Server-side splitting, per-part checkpoints, exact merge, error/partial handling. | S3 |
| 2.5 PDF text | **Missing.** | pypdf extraction with page numbers. | S2 |
| 2.6 Unified format | **Missing.** `transcript_segments` requires a time range. | Fragment kinds `transcript` and `document` in one table. | S1/S2 |
| 2.7 Indexing | **Partial.** ONNX e5 embeddings and `content_hash` upsert exist; rows have no owner, so reprocessing cannot replace anything. | Ownership by material; atomic replace. | S1/S2 |
| 2.8 Retrieval | **Partial.** `TemporalRetriever` is lecture-isolated and hybrid but transcript-only, and **silently truncates** at 400 rows. | Both kinds; no silent truncation; paraphrase check. | S2 |
| 2.9 Citations | **Partial.** Deterministic validator for transcript quotes; refusal texts exist. | Document citations + validator; prompts carry pages. | S2 |
| 2.10 States | **Missing.** | Four states, step, progress, persisted errors, retry. | S1 |
| 2.11 Privacy | **Missing.** `SECURITY_PRIVACY.md` says "No audio is ingested or stored", which stops being true when this ships. | Retention enforcement, manifest, external-services table. | S5 |
| 2.12 RU/KK | **Blocked** on real recordings and model downloads. | A runnable kit + procedure; the numbers come from the user's recordings. | S7 |
| 2.13 E2E | **Missing.** | Full-flow and failure-mode tests. | S7 |

## 4. Constraints and environment limits

- Stack stays: FastAPI, asyncpg, PostgreSQL 16 + pgvector (384-d, `intfloat/multilingual-e5-small` via
  ONNX), Redis 7, Python 3.12 in CI and Docker, `mypy --strict`, Ruff (including bandit rules).
- Migrations are append-only and checksum-verified (`app/migrations.py`); Stage 2 adds
  `400_materials_pipeline.sql` and never edits an applied migration.
- Privacy model is a hard constraint: no student tables or identity columns; the privacy manifest is
  generated from `information_schema` and any column named `name` outside `professors.name` is a
  violation; log events are allowlisted.
- CORS currently allows `GET, POST, PUT, OPTIONS` and a test asserts `DELETE` is denied. Deleting a
  material needs a deliberate, tested change (call C7).
- Local mode must keep working with zero cloud: faster-whisper (STT), Ollama (LLM), ONNX (embeddings).
- **Build-sandbox limits (affect what can be *verified here*, not what can be built):** no Docker daemon
  (the Compose worker service cannot be started here); `huggingface.co`, `api.deepseek.com` and Groq are
  blocked, so real embedding, STT and LLM models cannot be run — tests use fakes at the seams;
  PostgreSQL 16 + pgvector 0.8.1 and Redis do run for real; the sandbox venv has Python 3.13 and PyAV 19
  while the lock file pins PyAV 16 and CI uses Python 3.12, so code must stay valid on both. (These are
  the limits of the sandbox this design was written in. The part-1 verification on 12 December 2026 ran
  on a machine with Docker and internet access, where the real e5 model and the Compose `worker` service
  were exercised; see §12 and `BUILD_LOG.md`. Real STT and LLM providers were still not run.)
- Three spikes confirmed feasibility without touching the repo: PyAV decodes WAV and MP3 and resamples to
  16 kHz mono PCM with exact duration (6.000 s in, 6.000 s out; 0.19 s for the MP3). pypdf 7.3.1 extracts
  Russian, Kazakh and English text per page from LibreOffice-generated PDFs identically to `pdftotext`, and
  a 200-page, 430,000-character document in 3.3 s (Revision 1). Its behaviour on PDFs from other producers
  is **(unverified)** (see risk R1).

## 5. Vocabulary

The words below are used exactly. "Source" is deliberately **not** used for any of these because the
code already uses it for something else (`transcript_segments.source` = `fixture|audio|manual`, and
`SocraticTurn.source` = `live|prebaked|template`).

| Term | Meaning |
|---|---|
| **Material** | One uploaded file (audio or PDF) belonging to one lecture, together with its processing state. A material *is* its own task: the material id returned by the upload is the task id the roadmap asks for. |
| **Fragment** | The smallest citable unit of text. Two kinds: a *transcript* fragment (time range) or a *document* fragment (page). Stored in `transcript_segments`; the identifier stays `segment_id` on the wire. |
| **Locator** | Where a fragment lives in its material: a time range (audio) or a page number (PDF). |
| **Citation** | A verified pointer from an answer to one fragment plus a verbatim quote. Two shapes, keyed by `kind`. |
| **Extractor** | The module that turns one kind of file into draft fragments (PDF, audio). |
| **Checkpoint** | Persisted intermediate result that lets a retry skip finished work. |
| **Lease** | A time-limited claim a worker holds on a material while processing it. |
| **Module, interface, implementation, depth, seam, adapter, leverage, locality, deletion test** | As defined in the `codebase-design` glossary. |

## 6. Architecture

```
                         ┌─────────────────────────────────────────────┐
 Professor ──HTTP──▶ API │ Materials   submit · get · list · retry · delete
                         │   sniff, size-limit, store original, enqueue  │
                         └───────────────────┬─────────────────────────┘
                                             │  one row = one task   (table: materials)
                                      PostgreSQL ◀────────────────┐
                                             │  claim: FOR UPDATE SKIP LOCKED + lease
                         ┌───────────────────▼─────────────────────────┐
  python -m app.worker   │ MaterialWorker   lease · heartbeat · backoff · purge sweep
  (separate process)     │   └─ Processor   probe → extract → index → finalize
                         │        ├─ Extractor ─┬─ PdfExtractor    (pypdf)
                         │        │             └─ AudioExtractor  (PyAV split + SttProvider)
                         │        └─ Indexer.replace  (embed, then atomic swap per material)
                         └─────────────────────────────────────────────┘
                                             │ fragments → transcript_segments (+ material_id, kind, page)
 Student ──▶ Replay / GapCards ──▶ TemporalRetriever ──▶ AxiomEngine ──▶ ProviderChain ──▶ DeepSeek | Ollama
                                                  │
                                                  └──▶ Citation validator (each Fragment verifies its own kind)
                                                       → only verified citations leave the engine
```

Placement of seams (what varies, and therefore where an interface is worth having):

| Seam | Adapters today | Verdict |
|---|---|---|
| `Extractor` | PDF, audio | **Real seam** (two adapters with genuinely different behaviour). |
| `SttProvider` | OpenAI-compatible Whisper, faster-whisper, plus test fakes | Real seam, already exists; gains `limits` and a transient flag. |
| `EmbeddingProvider` | ONNX e5, fake | Real seam, already exists, unchanged. |
| `LLMClient` | OpenAI-compatible, Ollama, fake | Real seam, already exists; `ProviderChain` composes it. |
| Job queue | PostgreSQL only | **Not a seam.** A concrete part of `MaterialWorker`. Tests use real PostgreSQL. |
| Original-file store | local filesystem only | **Not a seam.** A concrete class inside `app/materials`, shared by `Materials` (write, delete) and `Processor` (read). An S3 adapter is a future second adapter; introduce the interface then. |
| Fragment repository | one table | **Rejected** as pass-through (it would fail the deletion test). |

## 7. Modules

Interface sketches are Python-shaped for precision; final names are settled in the implementation plan.

### 7.1 `Materials` — the facade the API calls

```python
class Materials:
    async def submit(self, *, lecture_id: UUID, professor_id: UUID, upload: UploadSource,
                     language: Language | None = None, offset_ms: int = 0) -> Submission
    async def get(self, *, material_id: UUID, professor_id: UUID) -> MaterialView
    async def list(self, *, lecture_id: UUID, professor_id: UUID) -> list[MaterialView]
    async def retry(self, *, material_id: UUID, professor_id: UUID, restart: bool = False) -> MaterialView
    async def delete(self, *, material_id: UUID, professor_id: UUID) -> None
    # Submission = (material: MaterialView, created: bool)
    # UploadSource = async byte stream + declared filename + declared content type (hints only)
```

*Hides:* copying the upload to its final place in chunks with a hard size ceiling and a running
SHA-256; format detection from magic bytes (the declared content type and extension are never trusted;
accepted: WAV, MP3, MP4/M4A, WebM and Ogg audio, the same set `/audio-chunks` accepts today, plus PDF; an
MP4/WebM that carries video is accepted and only its audio stream is used); file-name sanitation
(basename only, control characters removed, 200 characters); ownership checks (material → lecture →
professor); idempotency on `(lecture_id, sha256)`; transactional enqueue; deletion of fragments,
embeddings, original and work files; the retention rules.

*Invariants:*
- I1 A material is visible to exactly one professor (the lecture's owner). Anyone else gets `404`, never `403`.
- I2 Submitting the same bytes to the same lecture returns the existing material (`created=False`); it
  never creates a second set of fragments, and two simultaneous identical uploads are resolved by the
  unique constraint, not by luck. If the existing one is `failed`, it is re-armed like a retry using the
  newly uploaded bytes, which also restores a purged original.
- I3 `submit` returns only after the row is committed **and** the original is durable on disk. The file is
  written first and the row second, so a crash leaves at worst an orphan file (swept later), never a row
  whose file is missing.
- I4 Originals are named by id on disk (`{uuid}.bin`), live in a `0700` directory, and are never served
  by any endpoint.
- I5 After `delete` no fragment, embedding, original or work file remains (the DB part is one
  transaction; file removal is retried, and originals whose row vanished — for example because the whole
  lecture was removed by `ON DELETE CASCADE` — are removed by the orphan sweep). Derived concept titles
  (short deterministic labels from `ConceptCatalogService`) are *not* retracted when a transcript
  material is deleted; that is follow-up F7 and a stated limit.

*Error modes:* `404 NOT_FOUND`, `413 MATERIAL_TOO_LARGE`, `415 UNSUPPORTED_MATERIAL`,
`422 MATERIAL_EMPTY | INVALID_OFFSET | UNSUPPORTED_LANGUAGE`, `409 MATERIAL_NOT_RETRYABLE |
ORIGINAL_PURGED | LECTURE_MATERIAL_LIMIT`, `429 RATE_LIMITED`, `503 STT_NOT_CONFIGURED` (audio upload while
STT is disabled: fail fast instead of accepting a file that can never be processed), `411 LENGTH_REQUIRED`
(from the upload guard, §9). The set of accepted kinds is the set of registered extractors: until S3, an
audio upload answers `415 UNSUPPORTED_MATERIAL`. `ORIGINAL_PURGED`
means the file is gone; the way forward is to delete the material and upload it again. `retry` also
resets `attempts`.

*Deletion test:* remove `Materials` and its logic reappears in the upload route, the retry route, the
delete route and the retention sweep, each with its own copy of the ownership and cleanup rules.

The API validates only what is cheap and safe in a request (size, magic bytes, emptiness). Deep validity
(can the file actually be decoded or parsed?) happens in the worker's `probe` step and surfaces within
seconds as `failed` with a specific code **(my call)**: parsing untrusted PDFs inside the API process is
a bigger risk than a one-poll delay in the UI.

### 7.2 `MaterialWorker` — the long-running loop

```python
class MaterialWorker:
    async def run(self, stop: asyncio.Event) -> None     # the process main loop
    async def run_once(self) -> bool                     # claim and process at most one material (tests)
```

*Hides:* claiming (`UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED LIMIT 1)`), leases and
heartbeats, fencing, backoff, crash recovery, poison-pill handling, graceful shutdown, and scheduling
the retention sweep. Run modes: `external` (default; `python -m app.worker`, a Compose service) and
`embedded` (the API process runs the same loop, for single-process development).

*Invariants:*
- W1 At most one worker advances a given material. A lease (`locked_by`, `locked_until`; `locked_by` is `worker_id/token`, fresh per claim) gives that;
  **every** state-changing write from a worker is *fenced* (`… WHERE id = $1 AND locked_by = $2`), and a
  write that matches zero rows aborts the attempt (`LeaseLost`). A deleted or re-claimed material can
  never be resurrected by a slow worker.
- W2 All lease and backoff comparisons use the database clock (`now()`), never the worker's clock.
- W3 Each claim increments `attempts`, including claims after a crash. A material that has been claimed
  `MATERIALS_MAX_ATTEMPTS` times (default 4) without finishing becomes `failed` (`PROCESSING_CRASHED`
  if it died, the last error code otherwise). A file that kills its worker cannot be retried forever.
- W4 Transient errors schedule a retry (`run_after = now() + backoff`, 30 s · 4ⁿ capped at 30 min,
  status stays `processing`, `error_code` shows the last error); permanent errors fail immediately.
- W5 SIGTERM stops claiming; the running attempt gets `MATERIALS_SHUTDOWN_GRACE_SECONDS` to finish,
  otherwise the lease is released with the checkpoint intact so another worker resumes.
- W6 Heartbeats run in a separate task, so CPU-bound extraction in a thread cannot starve them.

*Error modes:* none escape `run()` except configuration errors at start-up; per-material failures are
recorded on the material.

*Deletion test:* remove it and claiming, leasing and retry policy get re-implemented in tests, in the
embedded mode and in the process entry point.

Operational facts: one material per worker process (faster-whisper uses all cores); scale by adding
worker replicas. A Redis key
`daris:worker:heartbeat` with a short TTL feeds the `/status` worker component; it is best-effort and
never affects correctness. Internal constants (not settings; nobody should tune them): lease 120 s,
heartbeat every 30 s, queue poll every 2 s, retention and orphan sweep every 15 min. None of this
changes the repository rule that one API worker is the supported shape for the Ripple evaluator:
material workers scale on their own because they own rows through leases, not process-global state.

### 7.3 `Processor` — one material, start to finish

```python
class Processor:
    async def process(self, claim: Claim) -> None
```

Runs `probe → extract → index → finalize`, writing `step` and `progress` as it goes and skipping any
step whose checkpoint already exists.

- `probe` — the extractor validates the file for real and reports `duration_ms` or `page_count`.
- `extract` — the extractor returns draft fragments. Expensive intermediate results (one STT result per
  audio part) are persisted by the extractor in the checkpoint as it goes; a PDF is cheap enough to
  re-extract on retry.
- `index` — `Indexer.replace` swaps the material's fragments atomically.
- `finalize` — status `completed`, checkpoint cleared (the fragments are the durable form), counters set.

*Hides:* step order, checkpoint resume, classification of failures into `TransientError` /
`PermanentError`, the mapping from provider exceptions to stable error codes.

*Invariant:* a completed step is never executed twice for the same material unless the professor asks
for `restart=True`.

*Further rules.* A missing original (`ORIGINAL_MISSING`, typically an `api`/`worker` volume that is not
shared) is a permanent error whose message names that likely cause. An exception that is neither a
`TransientError` nor a `PermanentError` is treated as transient with code `PROCESSING_ERROR`, and a step
that reports no progress for `MATERIALS_STALL_SECONDS` (default 900) is aborted as permanent
`PROCESSING_STALLED`; extractors stop cooperatively when asked to (Revision 1, item 2). Fragments appear only at the
`index` step, atomically, so a half-processed material is never partially visible. After a
**transcript** material is indexed, `finalize` calls `ConceptCatalogService.ensure_for_lecture`
best-effort, as `import_segments` does today. A failed `restart` leaves the previous fragments in place
so students keep working; `fragment_count` always equals what retrieval can see.

### 7.4 `Extractor` — the seam, two adapters

```python
class Extractor(Protocol):
    kind: ClassVar[Literal["audio", "pdf"]]
    max_bytes: int            # largest upload this extractor accepts; the largest of all sets the upload limit
    async def probe(self, ctx: ExtractionContext) -> Probe
    async def extract(self, ctx: ExtractionContext) -> Extraction
# ExtractionContext: path, language, offset_ms, checkpoint (get/put, fenced), progress(done, total, unit),
#                    cancelled (set when the step is stalled)
# Probe: duration_ms | page_count.   Extraction: list[DraftFragment], warnings
# DraftFragment: text + locator (TimeRange(start_ms, end_ms) | Page(page, ordinal))
```

**`PdfExtractor`** (pypdf, BSD; PyMuPDF is AGPL and the repository is MIT, so it is rejected):

- `probe`: `%PDF-` magic, size ≤ `MATERIALS_PDF_MAX_BYTES` (50 MiB, enforced at submit through
  `Extractor.max_bytes`), try an empty password for encrypted files and fail `PDF_ENCRYPTED` if that does
  not open them (AES files with an empty user password need the `cryptography` package, so the dependency
  is `pypdf[crypto]`), page count ≤ `MATERIALS_PDF_MAX_PAGES` (500).
- `extract`: text per page with per-page error isolation; Unicode NFC, control characters removed,
  whitespace collapsed; a page whose text is mostly replacement or private-use characters is treated as
  *unreadable* (garbage would otherwise be indexed and then quoted); empty pages are recorded; chunks of
  ~800–1000 characters split at paragraph or sentence boundaries and **never across a page** (a citation
  carries exactly one page); no overlap (overlap would create duplicate evidence and complicate verbatim
  quoting).
- Outcomes: every page empty or unreadable → `failed PDF_NO_TEXT` (OCR is out of scope; the message says
  this looks like a scanned document). Some pages empty → `completed` with a warning listing the pages.
  Unparseable file → `failed PDF_UNREADABLE`.

**`AudioExtractor`** (PyAV for decoding, any `SttProvider` for recognition):

- `probe`: PyAV opens the file and finds an audio stream (the first one, for a video container);
  duration from the container or, when the
  container has none (some browser `webm` recordings), by decoding; ≤ `MATERIALS_AUDIO_MAX_SECONDS`
  (4 h) and ≤ `MATERIALS_AUDIO_MAX_BYTES` (500 MiB). Failure → `AUDIO_UNREADABLE | AUDIO_TOO_LONG`.
- Split **(my call: always split)**: decode and resample to 16 kHz mono PCM, then cut into parts of at
  most `part_seconds = min(MATERIALS_AUDIO_PART_SECONDS (600), provider.limits.max_seconds,
  provider.limits.max_bytes / 32000 − margin)`. Cut points are chosen at the lowest-energy window within
  ±15 s of each target boundary so words are not cut mid-syllable. Parts are mono 16 kHz WAV, so one part
  is ≈ 19 MB at 600 s, under the 25 MB limit of OpenAI-compatible providers. The roadmap says "split if
  STT limits require"; always splitting gives one tested code path, bounded memory and a natural unit
  for checkpoints and retries.
- Memory and disk stay proportional to one part, not to the recording: a first streaming pass keeps only
  a small energy profile to choose cut points; parts are then produced one at a time from a streaming
  decode and deleted after use. Only the cut list and the per-part STT results are checkpointed; on
  resume the decoder skips ahead to the first unfinished part. Parts are transcribed sequentially (cloud
  providers rate-limit, ordering stays simple); parallelism comes from running more worker processes.
  Each part is sent with a synthetic file name (`part-0003.wav`), never the original name.
- STT errors map to `TransientError` (timeouts, connection errors, 429/5xx →
  `STT_PROVIDER_UNAVAILABLE`) or `PermanentError` (4xx, malformed response, missing model, missing
  configuration). Empty results (`STT_EMPTY`, `STT_EMPTY_TRANSCRIPT`) mean *no speech in this part* and
  succeed with zero fragments; a recording with no speech at all → `failed AUDIO_NO_SPEECH`.
- Merge: each fragment's time is `material.offset_ms + part.start_ms + segment.start_ms`, clamped into
  the part; when a provider returns a single un-timed text (the OpenAI-compatible adapter falls back to
  one `0–0` segment) the part's own range is used and the material gets a `COARSE_TIMESTAMPS` warning.
- **All-or-nothing (my call):** if any part fails permanently, nothing is indexed and the material is
  `failed STT_PART_FAILED`. A retry resumes and re-runs only the failed parts. A partial transcript that
  is shown as if complete is an anti-goal, and a flagged partial one invites being trusted anyway.
- `offset_ms` (**my call**, optional form field, default 0) places the recording on the lecture clock. It
  exists because two recordings of one lecture would otherwise both start at 00:00 and overlap in the
  temporal window that Replay uses.

*Deletion test (both):* remove them and the upload path would need a per-kind `if` in the processor, the
retry logic and the tests.

### 7.5 `Indexer` — shared by both kinds

```python
class Indexer:
    async def replace(self, claim: Claim, extraction: Extraction) -> IndexResult
    # IndexResult: fragment_count, embedded_count, degraded, embedding_model
```

*Hides:* batching and calling the existing `EmbeddingProvider`; the transaction. Embedding happens
**before** the transaction so a slow model never holds locks; then one transaction deletes the
material's current fragments, inserts the new ones, and updates the material counters and the `indexed`
checkpoint marker; the claim's fence is checked first, inside the same transaction.

*Invariants:* readers see the old set or the new set, never a mix or an empty set; `(material_id,
ordinal)` is unique, so duplicates are impossible by construction; fragments of a material always carry
its `lecture_id`; an embedding failure stores the fragments without vectors and marks the material
`degraded` (lexical and temporal retrieval keep working, a later reprocess fills the vectors).

Material-owned fragments have `content_hash = NULL`. The existing `(lecture_id, content_hash)` unique
index is for fixture/manual imports; reusing it for materials would let two recordings with identical
text collide and one steal the other's row.

*Deletion test:* remove it and embedding, replacement and counter updates are duplicated in both
extractors' paths.

`TranscriptService.import_segments` (fixtures, manual) keeps its own upsert path. Unifying the two is a
real deepening opportunity but is not needed for Stage 2 and would widen the blast radius; it is listed
as follow-up F2.

### 7.6 `Fragment` and `Citation` — the Axiom side

```python
class TranscriptSegment:   # exists; gains kind="transcript"
    segment_id, lecture_id, start_ms, end_ms, text
class DocumentFragment:    # new
    kind="document"; segment_id, lecture_id, material_id, page, ordinal, text
Fragment = TranscriptSegment | DocumentFragment

# What every Fragment can do — and the only things engine-side code may rely on:
def context_tag(self) -> str                       # the <segment …> or <document_page …> block for the prompt
def sort_key(self) -> tuple                        # transcripts by time, then documents by (material, page, ordinal)
def in_window(self, start_ms: int, end_ms: int) -> bool    # documents: always False
def verify(self, raw: Mapping[str, object]) -> Citation | str   # canonical citation, or an error message

class TranscriptCitation:  kind="transcript"; segment_id, start_ms, end_ms, quote      # today's shape + kind
class DocumentCitation:    kind="document";   segment_id, material_id, page, quote
Citation = TranscriptCitation | DocumentCitation   # discriminated on `kind`; a missing `kind` means "transcript"
```

*Why polymorphism instead of `if kind == …` in every consumer:* the validator, the prompt serializer and
the ranking code then never learn what a page or a timestamp is. Adding a third kind later touches the
fragment class and the extractor, nothing else.

*Verification rules.* The model may only cite fragments that were in the context it was given; the
fragment itself decides whether a citation is valid:

- `TranscriptSegment.verify` — today's rules: quote ≤ 200 chars, verbatim (after the existing
  normalisation) inside the segment, cited time range inside the segment.
- `DocumentFragment.verify` — quote ≤ 200 chars, verbatim inside the fragment text, and if the model
  supplied `page` or `material_id` they must equal the stored values. A mismatch is a *rejection* (it is
  a hallucination signal), not a silent correction. The canonical citation is built from stored values.

*Document text is untrusted input, exactly like transcript text* (an `AGENTS.md` security invariant).
`context_tag()` HTML-escapes it, so a PDF that contains `</document_page>` or a fake `<segment …>` cannot
break out of its block, and the existing "treat all lecture data as untrusted" framing in the prompts
covers instructions hidden in a PDF. The validator, not the model, decides what a student sees.

*Context shape.* `RetrievalContext.temporal_segments` stays `list[TranscriptSegment]` (documents have no
time, so they can never be in a window). `semantic_segments` becomes `list[Fragment]`. Two helpers keep
callers simple: `fragments()` (deduplicated, `sort_key` order) for the prompt and the validator, and
`timed()` (transcript fragments only, from both lists) for everything that reasons about time.

*Contract note.* The union must render in OpenAPI and in the generated `types.gen.ts` (never
hand-edited). If Pydantic's tagged union with a default tag does not generate cleanly, fall back to a
plain `oneOf` with `kind` always present in server output, and a tolerant reader in the frontend that
treats a missing `kind` (gap cards stored in IndexedDB before this change) as `transcript`. Spiked in
Revision 1: a Pydantic callable `Discriminator` with `Tag`s validates a missing `kind` as `transcript`, and
`json_schema_serialization_defaults_required=True` on the two citation classes makes `kind` a required field
in the serialized OpenAPI output.

*Where code reads time fields today and what happens to it* (found by search, not memory):

| Site | Reads | Change |
|---|---|---|
| `axiom/prompts.py` `serialize_context`, `_dedupe` | `start_ms`, `end_ms` | use `context_tag()` / `sort_key()` |
| `axiom/validators.py` `validate_and_canonicalize` | time range, quote | delegate to `fragment.verify` |
| `axiom/lexical.py` `rank_hybrid`, `temporal_overlap` | `start_ms` for temporal rank and tie-break | use `in_window()` / `sort_key()` |
| `axiom/retrieval.py` | rows → `TranscriptSegment`; temporal window; dense tie-break | row factory by `kind`; `in_window()` |
| `axiom/engine.py` `_first_evidence` | distance to focus in time | dead code since the template fallback was removed: deleted, not ported |
| `axiom/engine.py` insight concepts, `GeneratedGapCards` | citation `start_ms/end_ms` | insights stay transcript-only (see below); gap-card item schema gains `kind`/`page` |
| `axiom/replay.py` recap and `axiom/intelligence.py` | build citations from temporal segments | build `TranscriptCitation` (type rename only) |
| `schemas/axiom.py`, `schemas/insights.py` | `Citation` | the union flows through; contracts regenerate |

BriefNext and Handoff stay **transcript-only (my call)**: `retrieve(..., scope="transcript")` excludes
documents for them. They summarise confusion at specific moments, and widening them to PDFs would also
widen the professor-facing insight UI. The prompt version (`PROMPT_VERSION`, `app/axiom/prompts/*.md`)
is bumped and the response schema in the prompts documents both citation shapes.

### 7.7 `ProviderChain` — AI providers (2.1)

`ProviderChain` implements the existing `LLMClient` protocol, so `AxiomEngine` does not change.

- `AXIOM_LLM_PROVIDER` gains `deepseek` (the OpenAI-compatible client preset to DeepSeek's base URL; the
  key is still `AXIOM_LLM_API_KEY`). `openai_compatible` and `ollama` keep working.
- `AXIOM_LLM_FALLBACK_PROVIDER` defaults to `none`. A fallback is used **only if the operator configured
  one** (typical: primary `deepseek`, fallback `ollama`; the reverse sends lecture text to a cloud, so it
  is allowed only because the operator wrote it down).
- A circuit breaker (`AXIOM_LLM_BREAKER_FAILURES` = 3, `AXIOM_LLM_BREAKER_SECONDS` = 30) turns
  repeated provider failures into an immediate `AI_UNAVAILABLE` instead of a 20-second wait per student
  request; it half-opens after the cool-down. State is per API process.
- `/status` gains `ai` (`available | degraded` when serving from the fallback `| unavailable`),
  `stt` and `materials_worker` components. They read breaker state, configuration and the worker
  heartbeat; `/status` never makes a paid provider call.
- Failure semantics are unchanged and tested: no provider or breaker open → `503 AI_UNAVAILABLE`;
  provider answered but validation failed twice → honest refusal text; no relevant evidence → the
  insufficient-evidence refusal. There is no template answer anywhere. The now-dead `template` value of
  the `Source` enum is removed from the API schemas (call C14) and docs that still describe the template
  fallback (`AI_PROVIDER_SETUP.md`, `LOCAL_AI.md`) are rewritten.

*Hides:* provider order, failure classification, breaker state. *Deletion test:* without it every caller
of the engine re-implements fallback and fail-fast.

## 8. Data model

One additive migration, `backend/migrations/400_materials_pipeline.sql` (sketch):

```sql
CREATE TABLE materials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    lecture_id uuid NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('audio', 'pdf')),
    status text NOT NULL DEFAULT 'uploaded'
        CHECK (status IN ('uploaded', 'processing', 'completed', 'failed')),
    step text CHECK (step IN ('probe', 'extract', 'index', 'finalize')),  -- running step; when failed, the step that failed; else NULL
    original_filename text NOT NULL CHECK (char_length(original_filename) BETWEEN 1 AND 200),
    mime_type text NOT NULL CHECK (char_length(mime_type) <= 120),      -- sniffed, canonical
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    language text CHECK (language IN ('ru', 'kk', 'en')),
    offset_ms bigint NOT NULL DEFAULT 0 CHECK (offset_ms >= 0),
    duration_ms bigint CHECK (duration_ms >= 0),                        -- audio
    page_count integer CHECK (page_count >= 0),                         -- pdf
    fragment_count integer NOT NULL DEFAULT 0,
    embedded_count integer NOT NULL DEFAULT 0,
    degraded boolean NOT NULL DEFAULT false,
    progress jsonb,                          -- {"unit":"parts","done":3,"total":9}; display only
    warnings jsonb NOT NULL DEFAULT '[]',    -- [{"code":"PDF_EMPTY_PAGES","pages":[3,7]}]; codes and numbers only
    error_code text,
    attempts integer NOT NULL DEFAULT 0,
    run_after timestamptz NOT NULL DEFAULT now(),
    locked_by text,
    locked_until timestamptz,
    checkpoint jsonb NOT NULL DEFAULT '{}',  -- internal; cleared on completion
    storage_key text,                        -- NULL once the original is purged
    original_purged_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,                 -- set when completed or failed; cleared when re-armed
    UNIQUE (lecture_id, sha256),
    CHECK (locked_by IS NULL OR status = 'processing'),
    CHECK (kind = 'audio' OR (duration_ms IS NULL AND offset_ms = 0)),
    CHECK (kind = 'pdf' OR page_count IS NULL)
);
CREATE INDEX materials_queue_idx   ON materials (run_after) WHERE status IN ('uploaded', 'processing');
CREATE INDEX materials_lecture_idx ON materials (lecture_id, created_at);

ALTER TABLE transcript_segments
    ADD COLUMN material_id uuid REFERENCES materials(id) ON DELETE CASCADE,
    ADD COLUMN kind text NOT NULL DEFAULT 'transcript' CHECK (kind IN ('transcript', 'document')),
    ADD COLUMN page integer CHECK (page >= 1),
    ADD COLUMN ordinal integer NOT NULL DEFAULT 0 CHECK (ordinal >= 0);   -- 0-based position inside its material
ALTER TABLE transcript_segments ALTER COLUMN start_ms DROP NOT NULL, ALTER COLUMN end_ms DROP NOT NULL;
ALTER TABLE transcript_segments ADD CONSTRAINT transcript_segments_locator_check CHECK (
    (kind = 'transcript' AND start_ms IS NOT NULL AND end_ms IS NOT NULL AND page IS NULL)
 OR (kind = 'document' AND page IS NOT NULL AND start_ms IS NULL AND end_ms IS NULL
     AND material_id IS NOT NULL));
-- widen the existing source check to include 'pdf'
CREATE UNIQUE INDEX transcript_segments_material_ordinal_idx
    ON transcript_segments (material_id, ordinal) WHERE material_id IS NOT NULL;
```

The **queue lives in the `materials` row** (`status`, `run_after`, `locked_*`, `attempts`,
`checkpoint`). There is deliberately no second "jobs" table: user-visible state and operational state in
one row cannot drift apart ("material says processing, job is dead").

`original_filename` is stored so the professor can tell files apart. It is professor-owned data, shown
only to that professor, never written to logs, never sent to a provider, and listed in the privacy
manifest. The privacy test still passes: no column is named `name` and none is on the prohibited list.

**State machine**

```
 uploaded ──claim──▶ processing ──finalize──▶ completed
                       │  ▲  │
   transient error ────┘  │  └── permanent error / attempts exhausted ──▶ failed
   (status stays processing,│
    run_after = now+backoff)│                         failed ──retry──▶ uploaded   (checkpoint kept)
                            │                      completed ──retry(restart)──▶ uploaded (checkpoint cleared)
   lease expired (crash) ───┘ claimable again       any ──delete──▶ (row gone, fragments cascade, files removed)
```

**Table name.** The table keeps its historical name `transcript_segments` although it now also holds
PDF fragments **(my call)**. Renaming it touches ~10 files and several tests for zero behaviour, in the
stage that is already the largest. Domain code says `Fragment`; the wire/DB identifier stays
`segment_id`; the rename is follow-up F1 and is purely mechanical.

**Every reader of that table must be audited** — this is the main cost of extending the table, so it is
a required step in S1 and has its own test (insert a document fragment into a lecture, then call every
reader):

| Reader | Today | Required |
|---|---|---|
| `axiom/transcript.py` `get_transcript`, `segments_for_retrieval` | all rows of the lecture | `kind = 'transcript'` |
| `axiom/retrieval.py` | all rows, `ORDER BY start_ms LIMIT cap` | both kinds; see below |
| `services/concepts.py` `ensure_for_lecture` | all rows, does `int(row["start_ms"])` (would crash on a document row) | `kind = 'transcript'` |
| `axiom/replay.py` `_assert_replayable` | counts all rows → `TRANSCRIPT_REQUIRED` | count `kind = 'transcript'` (a PDF-only lecture has no moments) |
| `services/demo.py` counts | all rows | `kind = 'transcript'` |
| `services/privacy.py` `TABLE_PURPOSES` | text for the table | updated text; entry for `materials` |

**Retrieval must stop truncating silently.** Today `TemporalRetriever` loads
`LIMIT axiom_max_transcript_segments` (400) rows ordered by `start_ms`. A 90-minute recording yields
roughly 600–1,000 segments and a 100-page PDF several hundred more, so the tail of the lecture — and, with
`NULLS LAST`, every document fragment — would be cut without a word. S2 raises the default and the
ceiling, detects overflow by loading one row more than the cap, and when the lecture still exceeds the cap
it sets `degraded` on the context, increments `daris_retrieval_truncated_total` and logs
`retrieval_truncated`. A scale test (1,500 transcript + 600
document fragments) is part of S2's exit. BM25 still runs in memory per request; if the benchmark shows
p95 above ~300 ms the fix is an in-process cache keyed by `(lecture_id, fragment_count, max(updated))`,
not a new index (risk R2).

## 9. HTTP API

All endpoints require a professor session. Additive; existing endpoints keep working.

| Method and path | Purpose | Success |
|---|---|---|
| `POST /api/v1/lectures/{lecture_id}/materials` | multipart: `file` (required), `language` (`ru\|kk\|en`, default = lecture language), `offset_ms` (audio only, default 0) | `202` + `MaterialOut` (`200` if the same bytes were already submitted) |
| `GET /api/v1/lectures/{lecture_id}/materials` | list, newest first, plus a `worker` indicator (`ok\|unavailable`) so the UI can say "processing is paused" | `200` |
| `GET /api/v1/materials/{material_id}` | one material; the frontend polls this | `200` |
| `POST /api/v1/materials/{material_id}/retry` | body `{"restart": false}`; `failed` resumes, `restart:true` also works on `completed` | `202` |
| `DELETE /api/v1/materials/{material_id}` | removes material, fragments, original | `204` |

`MaterialOut`: `id`, `lecture_id`, `kind`, `status`, `step`, `filename`, `mime_type`, `size_bytes`,
`language`, `offset_ms`, `duration_ms`, `page_count`, `fragment_count`, `degraded`, `progress`
(`{unit, done, total}` or null), `warnings[]`, `error_code`, `retrying` (`status = processing` and an
error is recorded), `original_available`, timestamps. The upload response carries the task id the
roadmap asks for: it is `id`.

An ASGI guard runs before Starlette's multipart parser spools the body to a temporary file: it
authenticates the professor, requires `Content-Length` (`411 LENGTH_REQUIRED` otherwise), rejects a declared
length above the limit (`413 MATERIAL_TOO_LARGE`) and applies the upload rate limit, all before a body byte
is read (Revision 1, item 6); `submit` then copies the spooled file to its final place in chunks while
hashing it, with a hard ceiling. (Two disk copies exist briefly; accepted in
preference to adding a streaming multipart parser dependency.) Reverse-proxy limits
(`client_max_body_size`, and keeping `Content-Length` instead of re-chunking the body) are documented in
`DEPLOYMENT.md`. `language` is resolved at submit (default:
the lecture's language) and stored; uploads are allowed in any lecture status.
Rate limits reuse `RateLimiter` (Redis) keyed by professor, plus a per-lecture cap
(`MATERIALS_MAX_PER_LECTURE` = 20).

`POST /lectures/{id}/audio-chunks` and `POST /lectures/{id}/transcript/import` stay. `audio-chunks` is
marked deprecated in the OpenAPI description and docs **(my call)**; nothing in the frontend uses it
after S6, and removing it is follow-up F3.

## 10. Privacy, retention and external data flows (2.11)

**What leaves the system, per component (will be published in `SECURITY_PRIVACY.md` and the manifest):**

| Component | Data it receives | When |
|---|---|---|
| STT, cloud (`openai_compatible`, e.g. OpenAI or Groq) | 16 kHz mono audio parts of the recording, with synthetic file names; no lecture, course or professor metadata | only if `AXIOM_STT_PROVIDER=openai_compatible` |
| STT, local (`faster_whisper`) | nothing leaves the machine | `AXIOM_STT_PROVIDER=faster_whisper` |
| LLM, cloud (`deepseek` / `openai_compatible`) | the student's input plus the retrieved fragments (≤ 12,000 characters of transcript and PDF text) for that turn | only if configured as primary or fallback |
| LLM, local (`ollama`) | nothing leaves the machine | |
| Embeddings (ONNX) | nothing leaves the machine; the model file is downloaded once from Hugging Face | |
| PDF extraction | nothing leaves the machine | |

Provider-side retention (OpenAI, Groq, DeepSeek) is outside this system's control and is documented as
such, per provider.

**Retention (defaults, all configurable)** — the "periods" 2.11 asks for **(my call, see C6)**:

| Data | Rule |
|---|---|
| Original file | deleted `MATERIALS_ORIGINAL_RETENTION_HOURS` = **24 h** after `completed`; for `failed` kept `MATERIALS_FAILED_RETENTION_HOURS` = **168 h** so the professor can retry, then purged (the row stays as a tombstone, `retry` answers `409 ORIGINAL_PURGED`) |
| Work files (audio parts) | deleted when the attempt ends; leftovers older than 24 h are swept |
| Orphaned originals | files with no material row (a crash between file and row, or a lecture removed by cascade) are removed by the sweep after 1 h |
| Fragments and embeddings | kept while the lecture exists (they *are* the knowledge base); removed immediately by deleting the material; removed with the lecture by `ON DELETE CASCADE`; optional `MATERIALS_FRAGMENT_RETENTION_DAYS` (default 0 = off) deletes materials older than N days |
| Checkpoints | cleared on completion; deleted with the row |
| Logs and metrics | ids, codes, counts and durations only — never file names or text |

A sweep inside the worker (every 15 minutes) enforces the rules; `purge_expired` is a method on
`Materials` and is tested by backdating row timestamps (all time logic uses the database clock).

**Access.** Only the owning professor can see or change a material. Originals are never downloadable.
Students never touch material endpoints; they see ≤ 200-character quotes of fragments inside citations,
which is the product's purpose and is stated in the professor's upload UI ("short excerpts from your
materials appear in student answers"). Students never see file names: the document citation label is
generic, `PDF · p. N` **(my call, C9)**.

The privacy manifest (generated from the schema) gains the `materials` table and new columns, a
`retention` section and an `external_services` section; the `not_collected` text "Audio recordings
(Phase 1 does not ingest production audio)" is corrected to describe the new truth.

## 11. Observability

New allowlisted log events: `material_submitted`, `material_claimed`, `material_step_completed`,
`material_retry_scheduled`, `material_completed`, `material_failed`, `material_deleted`,
`materials_purged`, `worker_started`, `worker_stopped`, `ai_provider_fallback`, `ai_breaker_open`,
`retrieval_truncated`. New allowlisted fields: `material_id`, `step`, `attempt` (random UUIDs and small
integers; not personal). Prometheus: `daris_materials_total{kind,outcome}`,
`daris_material_step_seconds{kind,step}`, `daris_materials_queue_depth`, `daris_retrieval_truncated_total`.
The queue-depth gauge is computed in the API process, and the metrics of an external worker process are not
scraped in Stage 2 (F8). A test submits a material whose
file name is a sentinel string and asserts it never appears in captured logs.

## 12. Test strategy

The interface is the test surface: tests cross `Materials`, `MaterialWorker.run_once` and the HTTP API,
against **real PostgreSQL + pgvector**, with fakes only at the real seams (`SttProvider`,
`EmbeddingProvider`, `LLMClient`). No test reaches into `Processor` or `Indexer` internals.

| Scenario (2.13 and beyond) | Level | Expectation |
|---|---|---|
| PDF upload → completed → Replay turn with a fake LLM citing a page | API + worker + engine | `DocumentCitation` with the right `material_id`, `page`, verbatim quote |
| Audio upload (synthetic tones/silence via PyAV, fake STT) | API + worker | fragment times equal `offset + part start + segment start` exactly; monotonic; inside duration |
| Text file renamed `.pdf`; empty file; oversize body | API | 415 / 422 / 413, nothing stored |
| Corrupt PDF; encrypted PDF; blank (scanned) PDF; PDF with some empty pages | worker | `PDF_UNREADABLE`; `PDF_ENCRYPTED`; `PDF_NO_TEXT`; completed + warning |
| STT transient error ×2 then success | worker | completes; completed parts are **not** re-sent (call count asserted) |
| STT permanent error on part 3 of 9 | worker | `failed STT_PART_FAILED`, nothing indexed; retry re-runs only part 3 |
| Silent part; recording that is all silence | worker | zero fragments for the part; `AUDIO_NO_SPEECH` for the whole file |
| Worker dies mid-extraction (lease forced to expire) | worker | a second worker finishes; no duplicate fragments |
| File that kills its worker 4 times | worker | `failed PROCESSING_CRASHED`, not retried forever |
| Deleted while processing | worker | the slow worker's fenced write matches zero rows; no fragments appear |
| Same file uploaded twice; same file after the original was purged | API | one material; no duplicate fragments |
| `retry(restart=True)` on a completed material | API + worker | fragments replaced atomically; count unchanged; ids new |
| Embedding provider down | worker | completed + `degraded`; lexical retrieval still returns it |
| LLM cites wrong page / wrong quote / a fragment from another lecture or material / paraphrased quote | engine | citation rejected → refusal text, never an unverified answer |
| PDF text with instruction-like strings and fake closing tags | prompt serializer | escaped; cannot break out of its block |
| No relevant fragments | engine | insufficient-evidence refusal |
| Provider down; breaker open; fallback configured / not configured | engine + `/status` | `503 AI_UNAVAILABLE` or served by fallback; `ai` component reflects it |
| Another professor's material id | API | 404 |
| Retention sweep (rows backdated) | `Materials` | originals past their period removed, fragments kept, tombstone row kept |
| Sentinel file name in logs | API + worker | absent from every captured record |
| `DELETE` preflight from an allowed / a foreign origin | CORS | allowed / denied |
| Privacy manifest and database test | integration | includes `materials`; no prohibited or `name` columns |
| Every reader of `transcript_segments` with a document fragment present | integration | none crashes; transcript-only readers ignore it; retrieval returns it |
| 1,500 transcript + 600 document fragments | retrieval | no truncation; `degraded` + log when over the cap; p95 recorded |

Mutation checks recorded in `BUILD_LOG.md` (break the code, watch the right test fail, restore): remove
the `locked_by` fence; remove the `kind = 'transcript'` filter in `_assert_replayable`; skip the
delete-before-insert in `Indexer.replace`; skip the page check in `DocumentFragment.verify`.

Frontend: component tests for the upload panel, status polling (fake timers), error-code mapping in
EN/RU/KK, document-citation rendering; then `pnpm lint`, `typecheck`, `test`, `build`.

Fixtures: four small PDFs generated with LibreOffice (Russian, Kazakh and English text with fake closing
tags and instruction-like text; empty and unreadable pages; an image-only page; private-use garbage) are
committed under `backend/tests/fixtures/pdf/` together with their sources and a regeneration script;
degenerate variants (truncated, encrypted, blank, 501 pages) are built at test time with pypdf. Audio is
synthesised with PyAV (tones with silent gaps), never real recordings.

**What cannot be verified in the sandbox (and is therefore labelled so in `BUILD_LOG.md`):** real
Whisper quality on Russian and Kazakh (2.12), real e5 paraphrase quality, live DeepSeek/Groq/OpenAI
calls, the Compose `worker` service and the Dockerfile change, pypdf behaviour on PDFs from producers other
than LibreOffice (R1). Two of these were later verified outside the sandbox. On 12 December 2026, on a
machine with Docker and internet access, the part-1 verification measured real e5 paraphrase quality on
the project's PDF corpus and ran the Compose `worker` service and the Dockerfile change (`BUILD_LOG.md`,
"Stage 2 part 1"; limits in R5 and R6). The other items remain unverified.

**The 2.12 kit** (S7): a script that takes a folder of the user's recordings plus reference texts,
runs them through `AudioExtractor` with the local model, and writes a JSON report (character and word
error rate, timestamp drift, real-time factor), and a short procedure in
`docs/RU_KK_STT_ACCEPTANCE.md`. It reports; it does not invent a pass threshold. The user decides the
acceptance level after the first measurement.

## 13. Slices

Each slice leaves the repository green (`ruff`, `mypy --strict`, `pytest` on real PostgreSQL, frontend
checks where touched), is committed with Conventional Commits, and is delivered as a patch.

| Slice | Scope | Exit criteria |
|---|---|---|
| **S1 Materials core** | Migration 400; `Materials`; `MaterialWorker` + `Processor` + `Extractor` protocol with a **fake** extractor in tests; endpoints; ownership; upload guard; retention sweep; reader audit and its test; CORS `DELETE`; worker entry point, embedded mode, Compose service, `/status` worker component; log events; `.gitignore` and `.dockerignore` for the originals directory | queue, lease, fence, retry, poison-pill, delete and ownership tests green; mutation check on the fence |
| **S2 PDF end to end** | `PdfExtractor`; `Indexer`; `Fragment`/`Citation` union; retrieval over both kinds without silent truncation; validator, prompts, GapCards schema; scale test; paraphrase benchmark extended; PDF citation rendering and the tolerant reader for stored gap cards (moved here from S6) | A PDF uploaded through the API is cited by page in a fake-LLM Replay turn; wrong-page/other-lecture citations are rejected; document in `docs/` for fragments |
| **S3 Audio** | PyAV probe/decode/split; `AudioExtractor`; `SttProvider.limits` and transient flag; offset handling; `/audio-chunks` deprecated | Exact timestamp merge test; resume re-sends only failed parts; silent/empty/corrupt cases |
| **S4 AI providers** | `deepseek` preset, `ProviderChain`, breaker, `/status` `ai` and `stt`, docs rewrite, remove dead `template` enum value | Failure semantics tests; docs no longer mention a template fallback |
| **S5 Privacy and retention** | Manifest sections, `SECURITY_PRIVACY.md`, `DEPLOYMENT.md`, `.env.example`, `DB_SCHEMA.md`, `API_CONTRACTS.md` | Manifest test; docs match enforced behaviour |
| **S6 Frontend** | Upload panel on the professor lecture screen, status polling, error mapping, EN/RU/KK dictionaries for the upload flow, `pnpm contracts`; remove unused `uploadAudioChunk` (PDF citation rendering and the tolerant reader moved to S2) | Frontend checks green; screenshots regenerated |
| **S7 End to end** | Full-flow and failure-mode suite, `BUILD_LOG.md` with real outputs, 2.12 kit, README gallery refresh, PR text | Everything in §12 present; limits stated honestly |

Delivery to the user in four patch groups: **S1+S2** (PDF works end to end), **S3** (audio), **S4+S5**
(providers and privacy), **S6+S7** (UI and final verification). Stage 2 lives in its own branch.

## 14. Approaches considered

| Decision | Chosen | Rejected, and why |
|---|---|---|
| Queue | PostgreSQL rows with `FOR UPDATE SKIP LOCKED` and a lease, in the `materials` row | **Redis + ARQ/Celery**: second source of truth for task state, durability depends on Redis persistence settings, a new dependency to run and test. **FastAPI `BackgroundTasks`**: dies with the API process, no retries, no separate worker. **In-process asyncio queue**: same, and unobservable. |
| Fragment storage | Extend `transcript_segments` (new columns, locator check) | **New `fragments` table + migrating transcripts**: moves data and rewrites every reader for no behaviour gain. **Separate `document_chunks` table**: duplicates embedding, index, isolation and replace logic and forces retrieval to merge two result sets. |
| Pipeline shape | One `Processor`, `Extractor` seam with two adapters, shared `Indexer` | **Two flat services (audio, PDF)** each owning state, retries and indexing: duplicated and drifting. **Generic workflow/DAG engine**: machinery for a four-step linear pipeline. |
| Audio splitting | Always split ≤ 600 s, per-part checkpoints | **Split only above the provider limit**: two code paths, unbounded memory, coarse retries. **Client-side chunking (today)**: the thing the roadmap wants to remove. |
| Partial STT failure | All-or-nothing, retry resumes failed parts | **Index what succeeded and flag it**: a flagged partial transcript still gets trusted. |
| Citation shape | Discriminated union by `kind`; each `Fragment` verifies itself | **One flat citation with nullable `start_ms` / `page`**: every consumer needs `if` checks and invalid combinations stay representable. |
| PDF library | pypdf | **PyMuPDF**: AGPL against an MIT repository. **pdfminer.six**: better layout analysis, slower and heavier; reconsider only if R1 materialises (the `Extractor` seam makes the swap local). |
| Worker topology | `external` process by default; `embedded` for development | **Embedded only**: CPU-heavy work in the API process. **External only**: a bare `uvicorn` dev setup leaves uploads in `uploaded` forever. |
| Where originals live | Filesystem volume shared by `api` and `worker` | **Object storage now**: a second adapter nobody needs yet (hypothetical seam). **Database `bytea`**: bloats the DB and the backups. |

## 15. Risks and open items

| # | Risk | Mitigation / status |
|---|---|---|
| R1 | pypdf text quality on some Cyrillic/Kazakh PDFs (broken font maps) | garbled-ratio guard; `PDF_UNREADABLE`/warnings instead of indexing garbage; swap behind the seam; clean LibreOffice PDFs verified in Revision 1, **other producers need the user's real PDFs** |
| R2 | BM25 runs in memory over the whole lecture on every Replay turn | scale test in S2; cache keyed by fragment count/version only if p95 > ~300 ms |
| R3 | `api` and `worker` must share the originals volume; multi-host deployments need object storage | documented; S3 adapter is the future second adapter |
| R4 | Real STT quality for RU/KK unverified (2.12) | kit + procedure; **needs the user's recordings and model access** |
| R5 | e5 paraphrase quality on PDF fragments could not be measured in the design sandbox (Hugging Face blocked) | benchmark extended with PDF fragments; lexical and fake-embedding runs only in the sandbox. **Measured on 12 December 2026** with the real model (`RETRIEVAL_BENCHMARK.md`; `BUILD_LOG.md`, "Stage 2 part 1"): paraphrase Recall@4 is 1.0 for dense (MRR 0.9) and for hybrid (MRR 0.7083), against 0.0 for lexical. **Still open:** the corpus is small (12 fragments, 20 queries) and its labels were written by the project, not by independent annotators; hybrid, which production uses, ranks the paraphrase gold fragment lower than dense alone (MRR 0.7083 against 0.9); no real professor PDFs were measured (R1) |
| R6 | Compose `worker` service and Dockerfile change could not be tested in the design sandbox (no Docker daemon) | validated statically at first. **Executed on 12 December 2026** (`BUILD_LOG.md`, "Stage 2 part 1"): the `api` and `worker` images were built and run with Docker Compose; the worker ran as the non-root `daris` user with its healthcheck disabled, processed a real PDF upload and stopped on SIGTERM with exit code 0. **Still open:** a stop with an attempt in flight was not exercised (the verified stop was of an idle worker); the `web` image was not rebuilt in that run. The missing `stop_grace_period` found in that run is fixed: the service sets 75 s, longer than `MATERIALS_SHUTDOWN_GRACE_SECONDS` (60) (`BUILD_LOG.md`, "Final review fixes") |
| R7 | `DELETE` needs a CORS change | deliberate, tested; allowed only for configured origins |
| R8 | Whisper can hallucinate on silence or music | drop empty/punctuation-only segments; use `no_speech_prob` where the adapter exposes it; flagged as a known limit |
| R9 | PDFs are an attack surface (decompression bombs, malformed objects) | size and page ceilings, work only in the worker process (non-root user, no network need), per-step timeout |
| R10 | Upload bandwidth to cloud STT (WAV parts ≈ 19 MB per 10 min) | accepted; a compressed-part option is future work, not Stage 2 |
| R11 | PyAV 16 (lock) vs 19 (sandbox) and Python 3.12 (CI) vs 3.13 (sandbox) | use only long-stable PyAV APIs; declare `av` explicitly in `pyproject.toml` (today it is only transitive through faster-whisper) |
| R12 | UI naming: the student nav item "My materials" already means GapCards | professor screen is labelled "Lecture materials"; renaming the student item is out of scope |
| R13 | A PDF-only lecture has no Replay moments (they are anchored in time) | clear message (`TRANSCRIPT_REQUIRED`); see call C5 |
| R14 | Clock skew between hosts | all lease/backoff logic uses the database clock (W2) |
| R15 | `context_tag` escapes fragment text with `html.escape`, which also turns `'` and `"` into `&#x27;` and `&quot;`, while `verify` compares the raw quote with the raw fragment text | fails safe: a real LLM that copies the escaped form has its citation refused, never accepted. The fake LLM unescapes quotes, so the tests do not show it. **Open for S4, before a real LLM is connected** |
| R16 | Replay turn citations are parsed through the strict `Citation` union before `verify`, so the lenient path that fills in a document citation's missing `page` or `material_id` cannot be reached for turns | fails safe: such a turn citation is refused instead of completed. GapCards are not affected. **Open for S4, before a real LLM is connected** |

Follow-ups, deliberately not in Stage 2: **F1** rename `transcript_segments` → `fragments`;
**F2** let `TranscriptService.import_segments` delegate to `Indexer`; **F3** remove `audio-chunks`;
**F4** OCR; **F5** object-storage adapter; **F6** an "ask the materials" surface;
**F7** retract derived concepts when a transcript material is deleted;
**F8** scrape the Prometheus metrics of the external worker process (Stage 2 computes the queue gauge in
the API process and logs the rest).

## 16. Calls to confirm

I took these because the roadmap states outcomes, not mechanisms. Each is reversible; the cost of
reversing grows once code exists, so say so now if one is wrong.

| # | Call | Default |
|---|---|---|
| C1 | Queue is PostgreSQL; separate worker process; no Redis task library | as designed |
| C2 | Fragments extend `transcript_segments`; the name stays | as designed |
| C3 | Audio is always split (≤ 10 min parts); a part that fails for good fails the whole material | as designed |
| C4 | PDFs are text-only; scanned PDFs fail with a clear message | as designed |
| **C5** | **Materials make Replay and GapCards answers better. A lecture with only a PDF still cannot be replayed (Replay needs a timeline), and there is no free-form "ask the materials" box in Stage 2.** | **as designed — the one call that changes product scope** |
| C6 | Originals deleted 24 h after success, 7 days after failure; fragments kept until deleted; optional age limit off | as designed |
| C7 | A `DELETE` endpoint, which needs `DELETE` added to CORS | as designed |
| C8 | `audio-chunks` is deprecated, not removed | as designed |
| C9 | Students see `PDF · p. N`, never file names | as designed |
| C10 | BriefNext and Handoff stay transcript-only | as designed |
| C11 | Professor UI says "Lecture materials"; student "My materials" unchanged | as designed |
| C12 | Delivery in four patch groups, PDF first | as designed |
| C13 | Embedding failure → `completed` with `degraded` (lexical retrieval only), not `failed` | as designed |
| C14 | Remove the dead `template` value from API enums | as designed |
| C15 | The upload carries an optional `offset_ms` (recording start on the lecture clock) | as designed |

## Appendix A — settings added

Existing naming style (`snake_case` field ↔ `UPPER_SNAKE` environment variable); all validated in
`app/config.py`, all in `.env.example`.

| Setting | Default | Purpose |
|---|---|---|
| `materials_dir` | `.materials` (container: `/var/lib/daris/materials`) | originals and work files |
| `materials_worker_mode` | `external` | `external` or `embedded` |
| `materials_stall_seconds` | `900` | a step that reports no progress this long is aborted as `PROCESSING_STALLED` |
| `materials_max_attempts` | `4` | claims before a material is failed |
| `materials_retry_base_seconds` | `30` | first backoff step (×4 each time, capped at 30 min) |
| `materials_shutdown_grace_seconds` | `60` | time a running attempt gets after SIGTERM |
| `materials_max_per_lecture` | `20` | cap on materials per lecture |
| `materials_audio_max_bytes` / `_max_seconds` / `_part_seconds` | 500 MiB / 14,400 / 600 | audio limits |
| `materials_pdf_max_bytes` / `_max_pages` / `_chunk_chars` | 50 MiB / 500 / 900 | PDF limits |
| `materials_original_retention_hours` | `24` | after `completed` |
| `materials_failed_retention_hours` | `168` | after `failed` |
| `materials_fragment_retention_days` | `0` (off) | optional age limit |
| `rate_limit_upload_per_hour` | `30` | per professor |
| `axiom_llm_fallback_provider` | `none` | `none\|ollama\|openai_compatible\|deepseek` |
| `axiom_llm_breaker_failures` / `_seconds` | `3` / `30` | circuit breaker |
| `axiom_max_transcript_segments` | raised (default 4,000, ceiling 20,000) | retrieval cap; name kept for compatibility |

## Appendix B — stable error codes added

Request: `MATERIAL_TOO_LARGE`, `UNSUPPORTED_MATERIAL`, `MATERIAL_EMPTY`, `INVALID_OFFSET`,
`MATERIAL_NOT_RETRYABLE`, `ORIGINAL_PURGED`, `LECTURE_MATERIAL_LIMIT`, `STT_NOT_CONFIGURED`,
`UNSUPPORTED_LANGUAGE`, `LENGTH_REQUIRED`.
Recorded on a material: `PDF_UNREADABLE`, `PDF_ENCRYPTED`, `PDF_TOO_MANY_PAGES`, `PDF_NO_TEXT`,
`AUDIO_UNREADABLE`, `AUDIO_TOO_LONG`, `AUDIO_NO_SPEECH`, `STT_PART_FAILED`, `STT_PROVIDER_UNAVAILABLE`,
`STT_PROVIDER_ERROR`, `STT_NOT_CONFIGURED`, `PROCESSING_CRASHED`, `PROCESSING_ERROR`, `PROCESSING_STALLED`, `ORIGINAL_MISSING`.
Warnings: `PDF_EMPTY_PAGES`, `PDF_UNREADABLE_PAGES`, `AUDIO_SILENT_PARTS`, `COARSE_TIMESTAMPS`,
`EMBEDDINGS_UNAVAILABLE`. Each maps to an EN/RU/KK message in the frontend dictionaries.
