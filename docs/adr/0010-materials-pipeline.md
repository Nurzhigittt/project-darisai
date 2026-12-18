# ADR-010: Materials pipeline — PostgreSQL task queue, unified fragments, citation union

**Status:** Accepted (design approved 10 December 2026). Part 1 (slices S1 and S2, PDF) implemented on `feat/materials-pipeline` and verified on 12 December 2026, with open items named in the design's status table and in `BUILD_LOG.md`; S3–S7 not started.  
**Date:** 10 December 2026  
**Design:** [MATERIALS_PIPELINE.md](../architecture/MATERIALS_PIPELINE.md)

## Context

Stage 2 of the roadmap needs lecture audio and PDFs to be uploaded once, processed in the background and
turned into evidence that AI answers can cite and that the backend can verify. Today only transcripts
exist: they arrive as JSON or as small audio chunks transcribed inside the HTTP request, they live in
`transcript_segments` with a mandatory time range, and citations are validated by timestamp and quote.
The privacy model forbids student identities and requires that anything stored is documented and
enforceable.

## Decision

1. **Task queue in PostgreSQL.** A material row is its own task. Workers claim rows with
   `FOR UPDATE SKIP LOCKED`, hold a time-limited lease, write checkpoints, and every state-changing write
   is fenced by the lease holder. Processing runs in a separate process (`python -m app.worker`); an
   embedded mode exists for development. All time comparisons use the database clock.
2. **One fragment table.** `transcript_segments` gains `material_id`, `kind` (`transcript|document`),
   `page` and `ordinal`; `start_ms`/`end_ms` become nullable under a locator check. The table keeps its
   historical name. Material-owned fragments are replaced atomically per material, so reprocessing cannot
   duplicate them.
3. **Citations are a union keyed by `kind`.** `TranscriptCitation` (time range) and `DocumentCitation`
   (material and page). Each `Fragment` type verifies its own citations, so the engine, prompt serializer
   and validator do not branch on type. A citation whose page or material does not match the stored
   fragment is rejected, never corrected.
4. **One pipeline, two extractors.** A `Processor` runs `probe → extract → index → finalize` and resumes
   from checkpoints; PDF (pypdf) and audio (PyAV + any `SttProvider`) are adapters of one `Extractor`
   seam; indexing is shared. Audio is always split into ≤ 10-minute parts with per-part checkpoints; a
   part that fails permanently fails the whole material (no partial transcripts).
5. **AI providers.** A `ProviderChain` implementing the existing `LLMClient` adds a named `deepseek`
   provider, an optional operator-configured fallback and a circuit breaker. There is no implicit cloud
   fallback and no template answer.
6. **Retention is enforced by code.** Originals are deleted 24 h after success and 7 days after failure
   by default; fragments live until the material or lecture is deleted; deleting a material removes
   everything derived from it. Originals are never served.

## Alternatives considered

- Redis-based task library (ARQ/Celery): a second source of truth for task state and a new moving part.
- FastAPI `BackgroundTasks` / in-process queue: lost on restart, no retries, no separate worker.
- New `fragments` table or a separate `document_chunks` table: data migration and duplicated retrieval
  logic without behavioural gain.
- A flat citation with nullable `start_ms`/`page`: representable invalid states and `if` checks in every
  consumer.
- PyMuPDF for PDFs: AGPL against an MIT repository.
- Indexing partial transcripts with a warning: a flagged partial transcript is still trusted.

## Consequences

- The `materials` table mixes user-visible and operational state on purpose; a material cannot say
  "processing" while its task is dead.
- Every reader of `transcript_segments` must be audited and covered by a test (documents have no time
  range; one existing reader would crash on a `NULL`).
- The retriever must stop truncating silently; the default cap rises and truncation becomes visible.
- `DELETE` joins the CORS allow-list; the CORS test is updated deliberately.
- The `api` and `worker` services share a volume for originals. Multi-host deployments will need an
  object-storage adapter (a second adapter at a seam that does not exist yet).
- Cloud STT and LLM providers receive audio parts and retrieved text respectively; this is documented
  per provider, and local providers send nothing out.
- OCR, an "ask the materials" surface, renaming the table and removing `audio-chunks` are follow-ups.
- Real-model quality (RU/KK speech recognition, e5 paraphrase retrieval, pypdf on Cyrillic and Kazakh
  PDFs from producers other than LibreOffice) cannot be measured in the build sandbox and is verified
  separately. pypdf on clean LibreOffice-generated RU/KK/EN PDFs was verified while planning the first
  implementation part; see Revision 1 of the design document.
