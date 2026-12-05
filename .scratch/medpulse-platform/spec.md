# MedPulse AI — Medicine Supply Intelligence Platform

Status: ready-for-agent

## Problem Statement

Healthcare facilities frequently discover **Medicine** shortages only after **On-Hand Stock** runs empty, forcing emergency orders at higher cost and risking patient care. At the same time, neighboring **Facilities** often hold **Surplus Stock** or **At-Risk Stock** in **Batches** that expire unconsumed because supply teams lack unified visibility into consumption trends, **Batch**-level **FEFO** depletion, **Transport Route** constraints, and the causal reasoning needed to authorize proactive transfers.

## Solution

MedPulse AI provides a proactive, AI-powered supply intelligence platform built on a pure local deterministic forecasting and optimization engine. It continuously forecasts **Batch**-aware **On-Hand Stock** depletion across a network of **Facilities**, detects **At-Risk Stock** before expiry, proposes constraint-verified **Transfer Proposals** from surplus/expiring donors to deficit recipients, plans net **Procurement Recommendations** after accounting for **In-Transit Shipments** and pending transfers, and generates transparent **Decision Briefings** explaining root causes and quantified outcomes. Operators interact through a Clinical Precision command center supporting time-step simulation, disruption shock injection, RBAC-gated approval workflows, CSV/JSON import/export, and dual authentication modes (`demo` and `prod`).

## User Stories

1. As a Regional Director, I want to view a network-wide overview of predicted **Medicine** stockouts and **At-Risk Stock** across all **Facilities**, so that I can prevent shortages before **On-Hand Stock** hits zero.
2. As a Supply Officer, I want the platform to analyze historical consumption using trend-aware forecasting and **FEFO** **Batch** simulation, so that mid-horizon expirations never mask an upcoming shortage.
3. As a Facility Pharmacist, I want to see which **Batches** at my **Facility** contain **At-Risk Stock** that will expire before local consumption, so that we can dispense or transfer them before wastage occurs.
4. As a Supply Officer, I want the system to match donor **Facilities** holding **Surplus Stock** or **At-Risk Stock** with recipient **Facilities** facing predicted shortages, so that inventory is balanced across the network.
5. As a Supply Officer, I want every **Transfer Proposal** to enforce cold-chain compatibility, **Transport Route** capacity, post-transit shelf-life viability, and the **Donor Safety Floor**, so that transfers never create a secondary shortage or deliver spoiled stock.
6. As a Regional Director, I want to load the classic 3-**Facility** scenario (`Facility A`, `Facility B`, `Facility C` with `Medicine X`, `Medicine Y`, `Medicine Z`) out of the box, so that I can immediately demonstrate Facility A's 4-day stockout risk on Medicine X and Facility B's expiring surplus rescue.
7. As a Supply Officer, I want to switch to a larger 6-**Facility** regional network preset, so that I can evaluate multi-hop, cold-chain, and multi-**Batch** optimization at scale.
8. As a Regional Director, I want to inspect a **Decision Briefing** for every alert and **Transfer Proposal**, so that I understand why a shortage occurs, which **Facilities** and **Batches** are affected, and the counterfactual impact of acting versus doing nothing.
9. As a Supply Officer, I want to approve, modify the quantity of, or reject a **Transfer Proposal** with live constraint re-validation, so that authorized personnel retain human-in-the-loop control.
10. As a Supply Officer, I want approved **Transfer Proposals** to immediately deduct donor **Batches** into an **In-Transit Shipment** arriving after `transitDays`, so that inventory and transit states stay realistic.
11. As a Supply Officer, I want **Procurement Recommendations** to calculate dynamic reorder points using lead-time demand plus volatility-scaled safety stock while netting out **In-Transit Shipments** and pending **Transfer Proposals**, so that we never double-order medicines that redistribution can cover.
12. As a Supply Officer, I want **Procurement Recommendations** to flag `EXPEDITE` urgency when predicted days of supply are shorter than `supplierLeadTimeDays`, so that I can trigger emergency sourcing immediately.
13. As a Regional Director, I want to advance the simulation clock by `+1`, `+3`, or `+7` days, so that I can observe **FEFO** depletion, batch expiry, **In-Transit Shipment** deliveries, and recalculated forecasts over time.
14. As a Regional Director, I want to inject supply-chain shocks (demand spikes, supplier delays, and **Transport Route** disruptions), so that I can stress-test network resilience and see delayed **In-Transit Shipments** or re-routed proposals.
15. As a Regional Director, I want to upload a flat CSV or hierarchical JSON snapshot in either Replace Network or Upsert **Batches** mode with row-level validation and downloadable templates, so that I can test custom facility datasets.
16. As a Facility Pharmacist, I want to export network inventory, **Transfer Proposals**, **Procurement Recommendations**, and the audit trail as CSV or JSON, so that I can share operational reports outside the platform.
17. As an operator in `demo` mode, I want one-click sign-in across three pre-seeded roles (`Regional Director`, `Supply Officer`, `Facility Pharmacist`) or email/password login, so that evaluators can test RBAC workflows immediately without external infrastructure.
18. As an operator in `prod` mode, I want to authenticate via real Email OTP sent over SMTP or via Google OAuth 2.0 with role mapping from environment configuration, so that only verified personnel access production operations.
19. As a platform administrator, I want all runtime behaviors (`AUTH_MODE`, `AUTO_MIGRATE`, `AUTO_SEED`, `DEFAULT_SCENARIO`, `SESSION_SECRET`, `SMTP_*`, `GOOGLE_*`, `PROD_*_EMAILS`) exposed via validated environment variables, so that deployment across environments requires zero code changes.
20. As a Regional Director, I want every transfer decision, procurement approval, import, shock, and clock advance recorded with the authenticated operator's identity in a chronological audit log, so that supply-chain governance is fully traceable.

## Implementation Decisions

- **Runtime & Package Topology**: Unified TypeScript workspace combining a Vite + React + Tailwind CSS frontend with a Hono Node/TypeScript API server and a shared pure TypeScript intelligence engine.
- **Validated Configuration & Lifecycle Hooks**: On boot, the server parses only the environment variables consumed by active features via Zod (minimal runtime/store/mode vars initially; `SMTP_*`, `GOOGLE_*`, and `PROD_*` allowlist vars validated only when `AUTH_MODE=prod`). When `AUTO_MIGRATE` is enabled, it migrates the local JSON store schema forward cleanly; when disabled and a schema mismatch exists, it fails fast on startup. When `AUTO_SEED` is enabled and the store is uninitialized, it seeds the configured `DEFAULT_SCENARIO` and (in `demo` mode) the three pre-seeded operator accounts.
- **Dual Authentication Architecture**:
  - `AUTH_MODE=demo` enables password-verified (`crypto.scrypt` + timing-safe compare) login and one-click demo sign-in for `Regional Director`, `Supply Officer`, and `Facility Pharmacist`.
  - `AUTH_MODE=prod` disables demo login endpoints/UI completely, enforces non-empty `SESSION_SECRET`, and supports SMTP-backed numeric OTP codes (with TTL, hashed storage, and attempt limit) plus Google OAuth 2.0 Authorization Code flow (CSRF `state` cookie + token/userinfo exchange). Roles are assigned via `PROD_DIRECTOR_EMAILS`, `PROD_OFFICER_EMAILS`, and `PROD_DEFAULT_ROLE`.
  - Sessions use signed HTTP-only cookies verified on all protected API endpoints; RBAC middleware enforces `DIRECTOR`/`OFFICER` permissions on mutations and `DIRECTOR`-only permissions on shocks, imports, and scenario resets.
- **Intelligence Engine Pipeline (Pure Deterministic Functions)**:
  - **Simulated Clock (`currentSimDay`)**: All expiry, forecasting, and transit calculations operate strictly relative to an explicit `currentSimDay` clock parameter rather than wall-clock system time.
  - **Forecasting**: Damped Holt double exponential smoothing ($\alpha = 0.35, \beta = 0.15, \phi = 0.92$) over historical consumption paired with residual volatility ($\sigma$) and a day-by-day **FEFO** depletion simulation over active **Batches** to compute `Usable Stock`, `At-Risk Stock`, `daysOfSupply`, and 14-day confidence bands.
  - **Expiry Intelligence**: Identifies **Batch**-level `At-Risk Stock`, waste value exposure, urgency tiers, and recommended disposition actions.
  - **Redistribution Optimizer**: Matches donor **Facilities** (protecting a 10-day **Donor Safety Floor** on non-expiring **Batches** while allowing unconsumable **At-Risk Stock** rescue) to deficit recipients over valid **Transport Routes**, enforcing cold-chain, route capacity, and post-transit shelf-life (`remainingDays > transitDays + 2`) constraints, ranked by stockout days saved, waste value rescued, criticality, and transport cost.
  - **Procurement Planner**: Computes dynamic Reorder Point ($\hat{d} \cdot L + 1.645\sigma\sqrt{L}$) against net position (`Usable Stock` + **In-Transit Shipments** + active pending **Transfer Proposals**), emitting offset breakdowns and `EXPEDITE` flags when coverage is below supplier lead time.
  - **AI Decision Intelligence**: Synthesizes structured causal **Decision Briefings** detailing root causes, affected **Facilities**/**Batches**, and Do-Nothing vs. Act-Now counterfactuals.
- **Shared Audit Trail Service**: Built alongside transfer approvals and reused by procurement approvals, clock stepping, shock injection, and dataset imports to record every state-mutating event with the authenticated operator's identity and role.
- **Simulation & Shock State Machine**:
  - Advancing simulation days generates deterministic-seeded daily usage around each facility's demand profile, depletes **Batches** in **FEFO** order, converts expired units into logged spoilage, delivers arriving **In-Transit Shipments** and scheduled **Procurement Recommendations**, and recomputes pending proposals.
  - Injecting a `Route Disruption` shock blocks new proposals on the target **Transport Route** and delays any active **In-Transit Shipments** on that route by `+2` days with an audit log entry.
- **CSV / JSON Import & Export**: Supports hierarchical JSON network snapshots and a single flat **Batch**-level CSV schema (accepting scalar daily demand or semicolon-separated history, auto-generating default **Transport Routes** when omitted), with Zod row validation, downloadable templates, and a toggle between `Replace Active Network` and `Upsert Batches`.
- **Frontend UI Craft**: Operate-mode Clinical Precision light workspace using semantic `<dialog>` modals (`showModal()`, `::backdrop`, `overscroll-behavior: contain`), `@container`-queried responsive data tables with sticky headers, tabular numerals, an interactive SVG network redistribution flow graph, and 14-day depletion forecast charts.

## Testing Decisions

- **Testing Philosophy**: Test strictly through external behavior and public contracts—never test private helper internals or implementation details.
- **Primary Testing Seams**:
  1. **Intelligence & Simulation Engine Seam**: Pure functional boundary (`analyzeNetwork`, `stepSimulation`, `injectShock`, `applyTransferDecision`, `importDataset`) exercised with Vitest across the 3-facility classic scenario (verifying Facility A's 4-day Medicine X stockout, Facility B's expiring surplus rescue, cold-chain/shelf-life rejections, procurement netting, and FEFO depletion).
  2. **HTTP API & Auth/RBAC Seam**: Hono app request/response boundary exercised with Vitest (`app.request`) covering `demo` vs `prod` auth gating, SMTP OTP/OAuth validation & mocked transport boundaries, RBAC `403` enforcement, simulation persistence, `AUTO_MIGRATE`/`AUTO_SEED` boot behaviors, and CSV/JSON round-trips.
  3. **End-to-End Browser & Static Quality Seam**: Every vertical slice includes `tsc --noEmit`, ESLint, Vitest, and a Playwright CLI smoke test for its own flow in its Definition of Done; a final cross-slice regression suite verifies full end-to-end round-trips, accessibility, and `/impeccable` UI polish.

## Out of Scope

- External LLM API calls (OpenAI, Gemini, Anthropic) or unstructured free-text chat assistants.
- Real external PostgreSQL/Redis clustering or multi-region replication (local versioned JSON store behind clean persistence seam).
- Real physical logistics hardware integration (barcode scanners, IoT temperature probes).
- Multi-tenant organization management or self-service user registration beyond OTP/OAuth role allowlists.

## Further Notes

- Canonical vocabulary is maintained in `GLOSSARY.md`.
- Architectural decisions for pure local intelligence/storage and dual auth configuration are recorded in `docs/adr/0001-local-deterministic-intelligence-and-store.md` and `docs/adr/0002-dual-auth-mode-and-env-config.md`.
- After verifying seams, a brief throwaway logic prototype on the 3-facility example (`Facility A/B/C`, `Medicine X/Y/Z`) will confirm exact numeric behavior before breaking the spec into `.scratch/medpulse-platform/issues/` tickets for implementation.
