-- A demo reset advances this generation. Student credentials, Replay moments and
-- signed Replay state carry it, so capabilities from a previous run cannot be
-- reused when the same lecture is started again.
ALTER TABLE lectures
    ADD COLUMN IF NOT EXISTS session_epoch integer NOT NULL DEFAULT 0;

ALTER TABLE lectures
    ADD CONSTRAINT lectures_session_epoch_nonnegative CHECK (session_epoch >= 0);
