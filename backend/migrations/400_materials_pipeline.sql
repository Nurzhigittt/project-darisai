-- Materials pipeline part 1: uploaded lecture files (PDF) and their processing queue,
-- plus page/ordinal locators on the fragment table (transcript_segments).

CREATE TABLE materials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    lecture_id uuid NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('audio', 'pdf')),
    status text NOT NULL DEFAULT 'uploaded'
        CHECK (status IN ('uploaded', 'processing', 'completed', 'failed')),
    step text CHECK (step IN ('probe', 'extract', 'index', 'finalize')),
    original_filename text NOT NULL CHECK (char_length(original_filename) BETWEEN 1 AND 200),
    mime_type text NOT NULL CHECK (char_length(mime_type) <= 120),
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    language text CHECK (language IN ('ru', 'kk', 'en')),
    offset_ms bigint NOT NULL DEFAULT 0 CHECK (offset_ms >= 0),
    duration_ms bigint CHECK (duration_ms >= 0),
    page_count integer CHECK (page_count >= 0),
    fragment_count integer NOT NULL DEFAULT 0,
    embedded_count integer NOT NULL DEFAULT 0,
    degraded boolean NOT NULL DEFAULT false,
    progress jsonb,
    warnings jsonb NOT NULL DEFAULT '[]',
    error_code text,
    attempts integer NOT NULL DEFAULT 0,
    run_after timestamptz NOT NULL DEFAULT now(),
    locked_by text,
    locked_until timestamptz,
    checkpoint jsonb NOT NULL DEFAULT '{}',
    storage_key text,
    original_purged_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    UNIQUE (lecture_id, sha256),
    CHECK (locked_by IS NULL OR status = 'processing'),
    CHECK (kind = 'audio' OR (duration_ms IS NULL AND offset_ms = 0)),
    CHECK (kind = 'pdf' OR page_count IS NULL)
);

CREATE INDEX materials_queue_idx ON materials (run_after)
    WHERE status IN ('uploaded', 'processing');
CREATE INDEX materials_lecture_idx ON materials (lecture_id, created_at);

ALTER TABLE transcript_segments
    ADD COLUMN material_id uuid REFERENCES materials(id) ON DELETE CASCADE,
    ADD COLUMN kind text NOT NULL DEFAULT 'transcript' CHECK (kind IN ('transcript', 'document')),
    ADD COLUMN page integer CHECK (page >= 1),
    ADD COLUMN ordinal integer NOT NULL DEFAULT 0 CHECK (ordinal >= 0);

ALTER TABLE transcript_segments
    ALTER COLUMN start_ms DROP NOT NULL,
    ALTER COLUMN end_ms DROP NOT NULL;

ALTER TABLE transcript_segments ADD CONSTRAINT transcript_segments_locator_check CHECK (
    (kind = 'transcript' AND start_ms IS NOT NULL AND end_ms IS NOT NULL AND page IS NULL)
 OR (kind = 'document' AND page IS NOT NULL AND start_ms IS NULL AND end_ms IS NULL
     AND material_id IS NOT NULL));

ALTER TABLE transcript_segments DROP CONSTRAINT IF EXISTS transcript_segments_source_check;
ALTER TABLE transcript_segments ADD CONSTRAINT transcript_segments_source_check
    CHECK (source IN ('fixture', 'audio', 'manual', 'pdf'));

CREATE UNIQUE INDEX transcript_segments_material_ordinal_idx
    ON transcript_segments (material_id, ordinal) WHERE material_id IS NOT NULL;
CREATE INDEX transcript_segments_lecture_kind_idx
    ON transcript_segments (lecture_id, kind);
