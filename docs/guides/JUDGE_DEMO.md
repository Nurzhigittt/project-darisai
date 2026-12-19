# Judge demo backend orchestration

`scripts/judge_demo.py` drives the real backend. It does not inject Ripple
state or fabricate source labels. The competitor-facing UI/stage direction and
narrative remain a frontend/team responsibility; this script is the verified
backend runner and evidence producer.

## What it does

For each cycle it:

1. Authenticates the professor with the invite from the server environment.
2. Creates one isolated `is_demo=true` Bernoulli lecture through
   `POST /api/v1/demo/lectures` on the first cycle, then starts that same
   lecture after each backend reset on later cycles.
3. Joins **40 synthetic students** through the real REST join flow.
4. Opens **40 real WebSocket connections** using the configured public URL and
   browser Origin; each student sends one real Signal.
5. Keeps the clients connected while the real 20-second window and
   deterministic Ripple run.
6. Ends the lecture and generates BriefNext and Handoff through the real APIs.
7. Approves both, publishes Handoff and exercises Replay start and GapCards.
8. Calls the demo reset endpoint, verifies the lecture returns to `scheduled`
   and its 40 transcript segments are preserved, then repeats when
   `--cycles > 1`.
9. On cycle 2+, tries the previous cycle's Replay token after the next end and
   requires HTTP 401, proving that the session-epoch rotation revoked it.

AI output source is whatever the running API actually returned. With DeepSeek
disabled, BriefNext/Handoff use the deterministic quote-based `source=template`
path; Replay recaps are deterministic `source=template`; no result is labelled
`live`. With a configured DeepSeek provider, returned `source` values may be
`live` only when the provider actually passed validation.

## Verified CyberKórme run through production Compose + Caddy

Environment: local production-shape stack (`docker-compose.prod.yml`), Caddy
HTTPS/WSS with local CA, PostgreSQL 16 + pgvector 1.0.0, Redis, API, worker,
web and backup; DeepSeek disabled (no key in this environment). The invite was
provisioned with `python -m app.provision` and was not printed in the report.

```text
Command: judge_demo.py --cycles 2 --students 40 --duration 40
         --base-url https://localhost --ws-url wss://localhost/ws
         --origin https://localhost --ca-file <local-caddy-root.crt>

cycles:                 2
wall seconds total:     81.28
cycle 1: joined 40/40, accepted signals 40, Ripple updates 42
         BriefNext template, Handoff template, Handoff URL issued true
         Replay moments 1 (template), GapCards 1
         reset scheduled, transcript segments 40, wall 36.30 s
cycle 2: joined 40/40, accepted signals 40, Ripple updates 42
         BriefNext template, Handoff template, Handoff URL issued true
         Replay moments 1 (template), GapCards 1
         old Replay token: HTTP 401 rejected true
         reset scheduled, transcript segments 40, wall 35.36 s
```

Raw output: [`judge-demo-prod-two-cycles.json`](../../artifacts/evals/cyberkorme/judge-demo-prod-two-cycles.json).
The earlier 87.53 s single-cycle local artifact is historical and remains at
`artifacts/evals/local/judge-demo-90s.json`.

## Run it

Development API:

```bash
cd backend
AXIOM_LLM_PROVIDER=disabled AXIOM_STT_PROVIDER=disabled \
  python ../scripts/judge_demo.py --students 40 --duration 90
```

Production through the private API or Caddy:

```bash
python scripts/judge_demo.py --cycles 2 --students 40 --duration 40 \
  --base-url https://cyberkorme.example \
  --ws-url wss://cyberkorme.example/ws \
  --app-url https://cyberkorme.example \
  --origin https://cyberkorme.example \
  --invite "$PROD_INVITE"
```

For a local self-signed Caddy test use `--ca-file <root.crt>`; `--insecure` is
available only for disposable local tests. The script never uses a default
production Origin.

## Offline contingency

- **No internet / provider down:** keep the API process and local PostgreSQL /
  Redis running; run with DeepSeek disabled. The verified template path still
  delivers Replay, GapCards, BriefNext and Handoff, all labelled `template`.
- **Caddy/TLS unavailable:** for a laptop-only stand run the web/API directly
  on the same machine with `APP_BASE_URL=http://localhost:3000`; only use this
  local URL on the demo laptop, never on public Wi-Fi.
- **Laptop fallback:** keep the two-cycle JSON, screenshots and optionally a
  short screen recording of the verified run; be explicit that it is recorded
  evidence if shown while the live stack is unavailable.
- **Before each visitor:** reset via the API; after reset old Signal/Replay
  tokens and sockets are invalid by design. If anything is uncertain, delete
  the demo lecture and create a new one rather than implying the old state is
  isolated.

## Not covered by the script

The 40 clients are synthetic, not 40 people. They run on one orchestrator
machine; no human usability or real-phone accessibility claim is made. The
script does not perform the live AI security talk track; see
`backend/evals/adversarial.py` and `docs/reports/CYBERKORME_FINAL_VERIFICATION.md`.
