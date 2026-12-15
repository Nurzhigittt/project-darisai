-- A draft's "signal window" must name a moment the lecture summary shows. Drafts made
-- before concepts were bound to persisted clusters stored the quoted transcript span
-- instead (for example 00:09-00:18 while the lecture's moments were at 01:44 and 02:34).
-- For every concept whose window matches no confusion cluster of its lecture, clear the
-- window and its unique-signal count, as the generator now does when nothing matches.
-- Draft text, status and the decision history are left as they are.

WITH stale AS (
    SELECT i.id,
           jsonb_agg(
               CASE
                   WHEN e.concept->>'window_start_ms' IS NOT NULL
                    AND NOT EXISTS (
                        SELECT 1
                        FROM confusion_clusters c
                        WHERE c.lecture_id = i.lecture_id
                          AND c.start_ms = (e.concept->>'window_start_ms')::bigint
                          AND COALESCE(c.end_ms, c.start_ms) = (e.concept->>'window_end_ms')::bigint
                    )
                   THEN e.concept
                        || '{"window_start_ms": null, "window_end_ms": null, "unique_signals": null}'::jsonb
                   ELSE e.concept
               END
               ORDER BY e.position
           ) AS concepts
    FROM insights i
    CROSS JOIN LATERAL jsonb_array_elements(i.payload->'concepts')
        WITH ORDINALITY AS e(concept, position)
    WHERE jsonb_typeof(i.payload->'concepts') = 'array'
    GROUP BY i.id
)
UPDATE insights i
SET payload = jsonb_set(i.payload, '{concepts}', stale.concepts)
FROM stale
WHERE stale.id = i.id
  AND stale.concepts IS DISTINCT FROM i.payload->'concepts';
