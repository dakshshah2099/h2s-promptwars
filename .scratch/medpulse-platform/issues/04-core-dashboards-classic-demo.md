# 04: Core Dashboards on 3-Facility Classic Demo

**What to build:** Authenticated operators view the live 3-**Facility** classic demo across an executive Overview (KPI strip, prioritized **Decision Briefings**, and 14-day depletion forecast chart), an Inventory & Stockout Matrix, and an Expiry & Wastage Prevention table—all built in the Clinical Precision Operate-mode layout.

**Blocked by:** 02 (Demo Auth, Sessions & RBAC), 03 (Domain Engine)

**Status:** ready-for-agent

- [ ] Protected dashboard API serves current network state and freshly evaluated forecasts, expiry alerts, KPIs, and **Decision Briefings** for the seeded 3-**Facility** classic demo.
- [ ] Overview displays KPI summary cards, prioritized **Decision Briefings** explaining Facility A's 4-day `Medicine X` risk and Facility B's expiring **At-Risk Stock**, and an interactive 14-day depletion chart with confidence bands and stockout threshold line.
- [ ] Inventory Matrix and Expiry Prevention views render semantic HTML tables inside `@container`-queried responsive wrappers with sticky headers, tabular numerals, and **Batch**-level drill-down details.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (authenticated dashboard API contract), and Playwright CLI smoke test (sign in, verify 3-**Facility** KPIs, switch tabs, inspect **Batch** expiry details) pass.
