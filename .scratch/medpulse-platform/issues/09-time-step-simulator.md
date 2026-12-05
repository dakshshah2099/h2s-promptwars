# 09: Time-Step Simulator (Day Advance, Spoilage, Delivery Arrivals & Reset)

**What to build:** Authorized operators (`DIRECTOR`, `OFFICER`) advance `currentSimDay` by `+1`, `+3`, or `+7` days (or `DIRECTOR` resets the scenario), driving deterministic daily consumption, strict **FEFO** **Batch** depletion, expired **Batch** spoilage logging, arrival of **In-Transit Shipments** and scheduled POs, and fresh intelligence recalculation.

**Blocked by:** 06 (Transfer Approval Workflow, In-Transit Shipments & Shared Audit Service), 08 (Intelligent Procurement Planning with Redistribution Netting)

**Status:** ready-for-agent

- [ ] Advancing `currentSimDay` simulates each day sequentially: delivers arriving **In-Transit Shipments** and scheduled POs as new **Batches**, consumes seeded daily demand in strict **FEFO** order, and expires any **Batches** where `expiryDay <= currentSimDay` (recording wasted units/cost).
- [ ] Daily consumption appends to `dailyHistory` so Holt forecasts adapt dynamically over simulated days, and pending unapproved **Transfer Proposals** recompute cleanly from the updated state.
- [ ] Clock controls (`+1d`, `+3d`, `+7d`, `Reset`) record events via the shared Audit Trail service; `Reset` is restricted to `DIRECTOR`.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (multi-day FEFO depletion, exact spoilage day conversion, transit arrival on `arrivalDay`, reset restoration), and Playwright CLI smoke test advancing `+3` days after approving a transfer to confirm arrival pass.
