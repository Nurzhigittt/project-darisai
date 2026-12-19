# Deployment (Debian VPS, Docker Compose, Caddy)

This guide is for a single Debian host with Docker Engine and the Compose
plugin. DärisAI needs a persistent FastAPI process for WebSockets, PostgreSQL
with pgvector, Redis, the materials worker, Next.js, and Caddy for HTTPS/WSS.
For CyberKórme the offline/template path is the reliable standing fallback,
but the same stack also supports a configured DeepSeek provider.

**Do not reuse the development stack in production.** `docker-compose.yml` is
explicitly `daris-ai-dev`: it publishes development ports, uses known
credentials and enables seeding. Production has a distinct project name,
`PROD_*` variables, internal services, Caddy and backups in
`docker-compose.prod.yml`. Running production with the development file fails
the `dev-guard` service if `ENVIRONMENT=production`.

## 1. Approval and prerequisites

Before touching an existing server, obtain explicit owner approval and a
maintenance window for DNS, firewall, deploy or any destructive action. These
commands do not change DNS, firewall or unrelated services.

- DNS `A/AAAA` record for the chosen domain points to the VPS.
- Inbound firewall allows 80/tcp and 443/tcp only (plus the owner's existing
  SSH policy). Never publish 5432, 6379, 8000 or 3000.
- 2 vCPU / 4 GiB RAM / 40 GiB disk is the planning baseline. The cached E5
  model is roughly 235 MiB; the first pull/build takes several minutes.
- Keep `.env.production`, the model cache and backups out of Git. `.env.*` is
  ignored except the two example files.

## 2. Generate production secrets

On the server, from the checked-out repository:

```bash
python3 scripts/generate_prod_env.py \
  --domain cyberkorme.example \
  --email admin@cyberkorme.example
chmod 600 .env.production
mkdir -p backups && chmod 700 backups
```

The generator creates independent random values for the three app secrets,
PostgreSQL and Redis. It does not print them. Edit `.env.production` locally on
the server to configure the optional provider:

```dotenv
PROD_AXIOM_LLM_PROVIDER=openai_compatible
PROD_AXIOM_LLM_API_KEY=<DeepSeek key from the secret store>
PROD_AXIOM_LLM_BASE_URL=https://api.deepseek.com
PROD_AXIOM_LLM_MODEL=deepseek-flash
# Semantic groundedness for RU/KK/EN; adds judge calls to the budget.
PROD_AXIOM_USE_LLM_JUDGES=true
```

Leave STT disabled while Groq credentials are unavailable. With the provider
disabled, the application uses a deterministic quote-based `source=template`
response with `fallback_used=true`; it never labels that text `live` and never
switches to another provider automatically. Deterministic Replay recaps and
safety refusals are also labelled `template`. Never write a key into a
committed file, shell history or client bundle. The complete variable
reference is `.env.production.example`.

## 3. Validate, build and start

Always pass the production env file explicitly:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE config --quiet
$COMPOSE build
$COMPOSE up -d
$COMPOSE ps
```

Only `caddy` publishes host ports. Verify from the host:

```bash
ss -ltnp | grep -E ':(80|443|5432|6379|8000|3000)\b'
curl -fsS https://cyberkorme.example/ready
curl -fsS https://cyberkorme.example/api/v1/status
curl -fsSI https://cyberkorme.example/
```

`/ready` must be 200, `/api/v1/status` must report PostgreSQL, Redis, worker and
the configured provider mode truthfully, and an unknown path must be served by
the web image. Caddy redirects HTTP to HTTPS and proxies `/api/*`, `/ws`,
`/ready` and `/health` to FastAPI. WSS uses `wss://<domain>/ws`.

The `migrate` one-shot service runs before API/worker start. It applies raw SQL
migrations transactionally under a PostgreSQL advisory lock. Never edit an
already-applied migration; add a new numbered file.

## 4. Provision the professor account

Production never enables the development invite. Create an invite through the
private backend container after the stack is healthy:

```bash
$COMPOSE run --rm api python -m app.provision --name "Professor Name"
```

Without `--invite-code-stdin` the command prints one high-entropy invite code
once. Store that code in a password/secret manager and give it only to the
professor. Only a keyed HMAC hash is stored. For a scripted secret channel:

```bash
$COMPOSE run --rm -T api python -m app.provision \
  --name "Professor Name" --invite-code-stdin < /root/.config/daris-invite
```

Rotate a leaked invite without touching courses or lectures:

```bash
$COMPOSE run --rm api python -m app.provision --rotate-professor-id <uuid>
```

There is no public registration endpoint, and `AUTO_SEED` is fixed to `false`
in the production service environment.

## 5. Health, restart and persistence

- PostgreSQL, Redis, API and web have health checks; worker has a Redis
  heartbeat check and Caddy validates its config. Services use
  `restart: unless-stopped`.
- Named volumes persist PostgreSQL (`prod_pgdata`), Redis AOF
  (`prod_redisdata`), the E5 model cache, uploaded PDF originals and Caddy
  certificates/config. `backups/` is a host bind mount so it survives stack
  recreation.
- The API has one Uvicorn worker, as required by the single-evaluator
  architecture. Do not add `--workers` until evaluator ownership is redesigned.
- The worker gets `stop_grace_period: 75s`, longer than its 60 s materials
  shutdown grace, so a running attempt can finish or hand its claim back.

## 6. Backups and tested restore

`backup` runs `scripts/backup.sh` daily at `PROD_BACKUP_SCHEDULE_UTC` (default
02:00 UTC), and immediately when the service first starts. Each dump is
`pg_dump --format=custom`, verified with `pg_restore --list`, checksummed and
retained for `PROD_BACKUP_RETENTION_DAYS` (default 14). Taken from a live,
consistent PostgreSQL snapshot; Redis is ephemeral by design and is not a
backup source of truth.

Manual dump and verification:

```bash
$COMPOSE exec -T backup /usr/local/bin/backup.sh
$COMPOSE exec -T backup sh -c 'cd /backups && ls -lh && sha256sum -c *.sha256'
```

**Off-host copy is an owner action.** A backup on the same disk is not disaster
recovery. Copy `backups/` to an approved encrypted/off-site destination on a
schedule (for example, root's crontab with `rsync` to storage you control).
Do not enable that sync without approval.

Restore test into a separate database (never restore over the live `daris`
database during a test):

```bash
$COMPOSE exec -T db sh -c \
  'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
   -c "DROP DATABASE IF EXISTS daris_restore;" \
   -c "CREATE DATABASE daris_restore;"'
$COMPOSE exec -T backup ls /backups
$COMPOSE exec -T backup \
  /usr/local/bin/restore.sh /backups/<daris-stamp>.dump daris_restore
$COMPOSE exec -T db sh -c \
  'psql -U "$POSTGRES_USER" -d daris_restore -Atc \
   "SELECT count(*) FROM schema_migrations; SELECT extversion FROM pg_extension WHERE extname = '"'"'vector'"'"';"'
```

Keep the adjacent `.dump.sha256` sidecar from the trusted backup store. The script
hashes the selected archive itself before any database operation. This detects
corruption. It cannot authenticate a dump if both files were replaced.
Only `daris_restore` and `daris_test` qualify for a rehearsal by default.
Other database names require `ALLOW_DESTRUCTIVE_RESTORE=YES`. Use a plain
identifier or a PostgreSQL URL without a query string or fragment. The script
uses `pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error` and
prints the vector extension and migration count. For a production disaster,
restore into a fresh database and switch the application only after a
maintenance decision, or use the explicit destructive override. Verify login,
a lecture, transcript, materials, Replay and pgvector before switching.

## 7. Rollback and updates

See [ROLLBACK.md](ROLLBACK.md). At minimum:

1. Take a verified pre-change dump.
2. Build a new immutable `PROD_RELEASE_TAG`; never reuse a previously deployed
   tag for different code.
3. For an application-only rollback, set `PROD_RELEASE_TAG` to the previous
   tag and run `$COMPOSE up -d --no-build`.
4. Migrations are forward-only. If a new migration is not backward compatible,
   restore the pre-change dump into a fresh database under maintenance; do not
   hand-edit checksummed migration files.

## 8. Local development (do not use on the VPS)

```bash
cp .env.example .env
docker compose up --build
```

The development stack is `daris-ai-dev`; web is `http://localhost:3000`, API is
`http://localhost:8000`, and the documented development invite is
`DARIS-TEACH-2026`. It publishes ports for local testing and must not be
exposed to the internet.

## 9. Verification checklist before CyberKórme

```bash
# backend quality
cd backend && .venv/Scripts/python -m ruff check app tests evals  # WSL/Linux: .venv/bin/python
.venv/Scripts/python -m mypy app
TEST_DATABASE_URL=... TEST_REDIS_URL=... .venv/Scripts/python -m pytest -q

# frontend
cd ../frontend && pnpm lint && pnpm typecheck && pnpm test && pnpm build

# AI security layers
cd ../backend
python -m evals.adversarial
python -m evals.adversarial --live           # records blocked without a key
python -m evals.adversarial --live \
  --api-base-url https://cyberkorme.example --api-invite "$PROD_INVITE"

# real demonstration, twice through the real API + WebSockets
python ../scripts/judge_demo.py --cycles 2 --origin https://cyberkorme.example \
  --base-url https://cyberkorme.example --ws-url wss://cyberkorme.example/ws \
  --app-url https://cyberkorme.example --invite "$PROD_INVITE"
```

For the live provider, a missing credential must produce a blocked layer and
must never be shown as a pass. The model can still fail; deterministic
validators reduce risk but do not prove entailment or immunity to injection.

## Current status

This branch prepares and tests the deployment configuration; it has **not**
been deployed to the existing Debian VPS. Production host secrets, DNS,
firewall, ACME certificate issuance and off-host backup storage require the
owner's approval and access. See `docs/reports/CYBERKORME_FINAL_VERIFICATION.md`
for the exact local verification results and unresolved blockers.


### Proxy privacy

The production Caddyfile omits access logging and excludes HTTP access and
request error events from the default logger. Use aggregate application metrics
for HTTP failures. Review upstream load balancers and any logging overrides
before exposing a host. Never record live join links or bearer credentials.
