-- Where a draft's text came from, so the lecturer sees which model wrote it.
-- Additive: both columns are nullable and older rows keep NULL.

ALTER TABLE insights
    ADD COLUMN IF NOT EXISTS generator_provider text
        CHECK (generator_provider IS NULL OR char_length(generator_provider) BETWEEN 1 AND 64),
    ADD COLUMN IF NOT EXISTS generator_model text
        CHECK (generator_model IS NULL OR char_length(generator_model) BETWEEN 1 AND 200);

-- Before the fake client was labelled as a template, its canned drafts were stored as
-- 'live' and shown as live AI. That text is fixed: the headline "Lecture review" and a
-- first concept "Key concept" whose detail starts with "Based on the lecture excerpt:".
-- Only rows matching all three are relabelled; real model output and manual drafts
-- are left alone.
UPDATE insights
SET source = 'template',
    generator_provider = 'fake'
WHERE source = 'live'
  AND payload->>'headline' = 'Lecture review'
  AND payload->'concepts'->0->>'title' = 'Key concept'
  AND payload->'concepts'->0->>'detail' LIKE 'Based on the lecture excerpt:%';
