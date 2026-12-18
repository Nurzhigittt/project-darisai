# Documentation map

Start with the [root README](../README.md) for what DärisAI is, then the
[developer onboarding guide](guides/ONBOARDING.md) to run it locally.
The system overview with diagrams is [ARCHITECTURE.md](../ARCHITECTURE.md).

| Folder | What it holds |
| --- | --- |
| [`guides/`](guides/) | How to run, configure, deploy and demo the product |
| [`architecture/`](architecture/) | How each part works: API, database, AI layer, materials, privacy |
| [`adr/`](adr/) | Architecture decision records, numbered in the order they were made |
| [`design/`](design/) | Brand guide and design notes |
| [`reports/`](reports/) | Measured results, audits and verification evidence |
| [`handover/`](handover/) | Stage hand-off notes (P1 frontend, P2 backend, P3 Axiom) |
| [`plans/`](plans/) | Implementation plans, dated |
| [`contracts/`](contracts/) | Generated OpenAPI and WebSocket schemas, plus fixtures. Do not edit by hand: run `make contracts` |

Two files stay at this level: [ROADMAP.md](ROADMAP.md) (what is done and what is next) and
[BUILD_LOG.md](BUILD_LOG.md) (the commands that were actually run and their results).

## Guides

- [ONBOARDING.md](guides/ONBOARDING.md): from a clean checkout to a working local lecture
- [DEPLOYMENT.md](guides/DEPLOYMENT.md): Docker Compose, environment variables, hosting requirements
- [ROLLBACK.md](guides/ROLLBACK.md): application rollback and database restore policy
- [AI_PROVIDER_SETUP.md](guides/AI_PROVIDER_SETUP.md): configuring LLM and speech-to-text providers
- [LOCAL_AI.md](guides/LOCAL_AI.md): the local Faster-Whisper and Ollama path, with measured latency
- [JUDGE_DEMO.md](guides/JUDGE_DEMO.md): the 40-student, 90-second demo run by `scripts/judge_demo.py`
- [CyberKórme final verification](reports/CYBERKORME_FINAL_VERIFICATION.md): current test, adversarial, demo and deployment evidence
- [SMARTPHONE_ACCEPTANCE.md](guides/SMARTPHONE_ACCEPTANCE.md): manual checklist for real phones

## Architecture

- [API_CONTRACTS.md](architecture/API_CONTRACTS.md): REST endpoints and WebSocket events
- [DB_SCHEMA.md](architecture/DB_SCHEMA.md): tables, aggregate-only storage, migrations
- [SECURITY_PRIVACY.md](architecture/SECURITY_PRIVACY.md): threat model, tokens, honest limits
- [AXIOM_ARCHITECTURE.md](architecture/AXIOM_ARCHITECTURE.md): the AI layer behind Replay, GapCards and teacher intelligence
- [GUARDRAILS.md](architecture/GUARDRAILS.md): Axiom safety controls (results are in reports)
- [MATERIALS_PIPELINE.md](architecture/MATERIALS_PIPELINE.md): PDF and materials ingestion, queue and citations
- [FRONTEND_REFACTORING.md](architecture/FRONTEND_REFACTORING.md): the shared hooks in `frontend/src/lib`

## Design

- [BRAND.md](design/BRAND.md): palette, logo, typography and asset rules
- [academic-landing.md](design/academic-landing.md): notes on the student-first landing page

## Reports

- [SPEC_AUDIT.md](reports/SPEC_AUDIT.md): the specification read against the implementation
- [BACKEND_VERIFICATION.md](reports/BACKEND_VERIFICATION.md): backend requirement-by-requirement matrix
- [PERFORMANCE_REPORT.md](reports/PERFORMANCE_REPORT.md): synthetic WebSocket load test
- [RETRIEVAL_BENCHMARK.md](reports/RETRIEVAL_BENCHMARK.md): dense, lexical and hybrid retrieval compared
- [GUARDRAILS_REPORT.md](reports/GUARDRAILS_REPORT.md): Axiom evaluation and adversarial results
- [AI_PRODUCTION_READINESS.md](reports/AI_PRODUCTION_READINESS.md): prewarm, cache, cost and limits
- [FINAL_PUBLICATION.md](reports/FINAL_PUBLICATION.md): the 26 November 2026 merge and public demo check
- [CYBERKORME_AUDIT.md](reports/CYBERKORME_AUDIT.md): prioritized CyberKórme audit and execution plan
- [CYBERKORME_FINAL_VERIFICATION.md](reports/CYBERKORME_FINAL_VERIFICATION.md): final verified results and unresolved blockers

Raw evidence for these reports (JSON results, audio fixtures) is in [`artifacts/`](../artifacts/).

## Handover

- [HANDOVER.md](handover/HANDOVER.md): the original project handover, 25 November 2026
- [P1.md](handover/P1.md): frontend experience
- [P2.md](handover/P2.md): backend completion
- [P3.md](handover/P3.md): Axiom AI engine
