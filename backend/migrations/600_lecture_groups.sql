-- Student groups (for example "IS-21") that a professor attaches to a lecture.
-- A group is only a label owned by the professor: there is no membership list and no
-- student identity. A student picks a group when joining; the choice lives on the
-- temporary signal token in Redis and only per-group aggregates reach PostgreSQL.
-- The label column is deliberately not called "name" so the privacy audit stays strict.

CREATE TABLE IF NOT EXISTS class_groups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    professor_id uuid NOT NULL REFERENCES professors(id) ON DELETE RESTRICT,
    label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 40),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (professor_id, label)
);

CREATE TABLE IF NOT EXISTS lecture_groups (
    lecture_id uuid NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,
    group_id uuid NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
    position smallint NOT NULL DEFAULT 0 CHECK (position >= 0),
    accepted_signals bigint NOT NULL DEFAULT 0 CHECK (accepted_signals >= 0),
    unique_participants integer CHECK (unique_participants >= 0),
    PRIMARY KEY (lecture_id, group_id)
);

CREATE INDEX IF NOT EXISTS lecture_groups_group_idx ON lecture_groups (group_id);

-- When set, replay tokens issued for the lecture expire at this moment instead of after
-- the default replay lifetime.
ALTER TABLE lectures ADD COLUMN IF NOT EXISTS replay_closes_at timestamptz;
