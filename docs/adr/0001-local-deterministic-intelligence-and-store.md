# Local Deterministic Intelligence Engine and File-Backed Store

MedPulse AI requires zero external LLM or database dependencies to run its forecasting, expiry, redistribution, and procurement workflows out of the box. We chose a pure TypeScript statistical engine (damped Holt double exponential smoothing, day-by-day FEFO simulation, constraint-aware priority flow matching, dynamic ROP, and template-synthesized causal Decision Briefings) paired with a versioned JSON state store managed via `AUTO_MIGRATE` and `AUTO_SEED`.

## Considered Options
- **External LLM API + Postgres**: Richer free-form prose and relational SQL, but breaks zero-key offline demos, introduces non-deterministic recommendations, and requires database provisioning before first launch.
- **Python FastAPI + React**: Strong SciPy ecosystem, but splits the codebase across two runtimes and complicates single-command startup and shared domain types.

## Consequences
- All intelligence outputs are 100% deterministic, fast, and unit-testable without network mocks.
- Future scaling to multi-tenant concurrency or generative copilot chat can wrap or replace the engine interface and store adapter behind the same API contract.
