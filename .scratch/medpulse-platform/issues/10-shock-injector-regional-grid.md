# 10: Disruption Shock Injector & 6-Facility Regional Grid

**What to build:** `DIRECTOR` operators can switch live between the 3-**Facility** classic demo and a rich 6-**Facility** regional network preset (10 **Medicines** including cold-chain biologics, 25+ **Batches**), and inject supply-chain shocks (`Demand Spike`, `Supplier Delay`, `Route Disruption`) via native `<dialog>` to test AI adaptation and in-transit resilience.

**Blocked by:** 09 (Time-Step Simulator)

**Status:** ready-for-agent

- [ ] 6-**Facility** regional network preset (`Central Depot`, `City General`, `Northside Trauma`, `Riverside Clinic`, `Hilltop Rural Health`, `Coastal Care`) seeded cleanly with cold-chain constraints, multi-batch expiries, and asymmetric **Transport Routes**.
- [ ] Native `<dialog>` Shock Injector (`DIRECTOR` only, `403` for `OFFICER`/`PHARMACIST`) supports:
  - `Demand Spike`: scales projected/simulated daily consumption on a target (**Facility**, **Medicine**) or network-wide.
  - `Supplier Delay`: extends `supplierLeadTimeDays` on a target **Medicine** and shifts pending PO arrivals.
  - `Route Disruption`: marks a **Transport Route** disrupted (blocking new **Transfer Proposals** on that route) and adds `+2` transit delay days to any active **In-Transit Shipments** currently on that route with an audit log entry.
- [ ] Scenario switcher in the command bar switches cleanly between `classic-3-facility` and `regional-6-facility` and logs the switch.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (6-**Facility** preset intelligence, demand spike expedite escalation, route disruption blocking + `+2d` in-transit delay), and Playwright CLI smoke test switching presets and injecting a shock pass.
