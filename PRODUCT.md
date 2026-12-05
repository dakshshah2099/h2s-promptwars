# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Regional Directors**: Oversee multi-facility medicine supply networks, switch network presets, inject disruption shocks, import/export datasets, and review network-wide risk.
- **Supply Officers**: Review predictive stockouts and expiry risks, approve/modify/reject inter-facility **Transfer Proposals**, approve **Procurement Recommendations**, and advance the simulation clock.
- **Facility Pharmacists**: Monitor local **On-Hand Stock**, **At-Risk Stock** expirations, and export reports in a read-only operational view.

## Product Purpose

Prevent medicine shortages and avoidable expiry wastage before they happen. **MedPulse AI** turns batch-level inventory, historical consumption, and transport route constraints into proactive forecasts, **FEFO** expiry alerts, constraint-verified redistribution proposals, and net procurement plans.

## Positioning

A 100% deterministic, zero-external-API supply intelligence engine (Damped Holt smoothing + day-by-day **FEFO** simulation + constrained flow matching + dynamic $\text{ROP}$ netting) paired with human-in-the-loop RBAC approvals, counterfactual **Decision Briefings**, and a live time-step/shock simulator.

## Operating Context

Healthcare supply-chain operations and live evaluator demonstrations. Built around a preloaded 3-facility classic scenario (`Facility A`, `Facility B`, `Facility C` with `Medicine X`, `Medicine Y`, `Medicine Z`) and a 6-facility regional grid, plus dual auth (`demo` 3-role quick sign-in and `prod` Google SMTP OTP + Google OAuth 2.0).

## Capabilities and Constraints

- Unified TypeScript workspace (Vite + React + Tailwind CSS + Hono Node API + `node:sqlite` WAL database).
- Canonical domain vocabulary maintained in `GLOSSARY.md`.
- Strictly local intelligence engine with explicit `currentSimDay` simulated clock.
- Native `<dialog>` overlays (`showModal()`, `overscroll-behavior: contain`) and `@container`-queried responsive tables.

## Brand Commitments

- Name: **MedPulse AI**
- Surface mode: **Operate** (high-density scanability, tabular numerals, calm clinical authority).

## Evidence on Hand

- Working 13-slice implementation with 26 Vitest unit/API tests and 12 Playwright E2E specs.
- Preloaded `classic-3-facility` and `regional-6-facility` datasets plus flat CSV / hierarchical JSON import/export templates.

## Product Principles

1. **Prevent before reacting**: Surface days-until-stockout and unconsumable expiring units days ahead of failure.
2. **Explain every recommendation**: Every alert and transfer proposal states its root cause, constraints verified, and Do-Nothing vs. Act-Now counterfactual.
3. **Human-in-the-loop accountability**: Every transfer, PO, shock, and import is RBAC-gated and recorded in a chronological audit trail.
4. **Precision over ornament**: Controls, tables, and diagrams optimize for rapid clinical triage.

## Accessibility & Inclusion

- High-density tabular scanability (`tabular-nums`), WCAG AA contrast (`>= 4.5:1`), full keyboard navigation, and responsive tablet/mobile support.
