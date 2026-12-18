# Rollback runbook

DärisAI uses immutable release tags for built images and forward-only,
checksum-verified SQL migrations. A rollback is therefore either an
application-only image switch or a database restore; it is not editing an
already-applied migration.

## Before every production change

1. Record the current `PROD_RELEASE_TAG` and image IDs:

   ```bash
   COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
   $COMPOSE images
   docker image inspect "daris-ai-backend:$PROD_RELEASE_TAG" --format '{{.Id}}'
   ```

2. Run a manual backup and keep its checksum off-host:

   ```bash
   $COMPOSE exec -T backup /usr/local/bin/backup.sh
   ```

3. Read the new migration. If it drops or rewrites data, or is not
   backward-compatible with the previous application image, treat the change
   as maintenance-window only.

## Application-only rollback (preferred)

Use this when the previous and current application versions are compatible
with the current schema.

1. Set `PROD_RELEASE_TAG` in the server's local `.env.production` to the
   previous immutable tag. **Never rebuild under the old tag**; pin the exact
   image that was running before.
2. Recreate only application containers without rebuilding:

   ```bash
   $COMPOSE up -d --no-build api worker web migrate
   ```

   `migrate` runs the migration runner; because applied files are
   checksum-verified and skipped, it is a no-op if the schema is unchanged.
   If the previous image does not know about a newer migration, its startup
   contract is not compatible — use the database rollback below.
3. Verify:

   ```bash
   $COMPOSE ps
   curl -fsS https://<domain>/ready
   curl -fsS https://<domain>/api/v1/status
   ```

## Database rollback or disaster restore

Migrations are forward-only. There is no down migration and no silent drop.

1. Stop the API, worker and web so no process writes during the restore:

   ```bash
   $COMPOSE stop api worker web
   ```

2. Restore the verified pre-change dump into a **fresh** database using the
   procedure in [DEPLOYMENT.md](DEPLOYMENT.md) §6. Do not restore over the
   live database as a test.
3. Ask the owner to approve switching `PROD_DATABASE_URL` to the restored
   database (or, during a declared maintenance window, use the restore
   script's explicit `ALLOW_DESTRUCTIVE_RESTORE=YES` override against the live
   database after taking a safety dump).
4. Restore the previous application image tag, start `api worker web`, and
   check `/ready`, `/api/v1/status`, professor login, a known lecture,
   transcript retrieval, materials and a Replay call.
5. Re-enable traffic only after checks pass. Keep the failed database dump
   and both image tags for post-incident review.

## Verification after any rollback

- `$COMPOSE ps` shows healthy services.
- Only Caddy publishes ports; PostgreSQL and Redis remain private.
- `schema_migrations` checksums remain unchanged.
- Materials worker heartbeat is present in Redis.
- The invite login still works; no development invite works.
- A backup can be listed and restored into `daris_restore`.

Do not delete unrelated containers, volumes or host services while rolling
back. Do not force-push, rewrite shared history, or merge the outdated
`feat/vercel-supabase` branch.
