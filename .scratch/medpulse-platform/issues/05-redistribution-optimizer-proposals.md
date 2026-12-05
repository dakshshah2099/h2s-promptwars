# 05: Redistribution Optimizer & Read-Only Transfer Proposals

**What to build:** The intelligence engine matches donor **Facilities** holding **Surplus Stock** or **At-Risk Stock** with deficit recipients over valid **Transport Routes** while enforcing cold-chain, capacity, shelf-life viability, and the 10-day **Donor Safety Floor**, surfacing ranked read-only **Transfer Proposals** with counterfactual impact in the UI.

**Blocked by:** 03 (Domain Engine), 04 (Core Dashboards on 3-Facility Classic Demo)

**Status:** ready-for-agent

- [ ] Optimizer protects a 10-day **Donor Safety Floor** on non-expiring **Batches** while allowing unconsumable **At-Risk Stock** to be rescued whenever `batchRemainingDays > transitDays + 2` and the recipient consumes it before expiry.
- [ ] Enforces cold-chain route capability (`requiresColdChain => coldChainCapable`) and per-route `maxTransferUnits` constraints; ranks proposals by stockout days saved, waste value rescued, **Medicine** criticality, and transport cost.
- [ ] Classic 3-**Facility** scenario produces a top-ranked `Facility B -> Facility A` **Transfer Proposal** for `Medicine X` rescuing expiring units and eliminating Facility A's 4-day stockout risk without violating Facility B's local safety buffer, plus balanced proposals for `Medicine Y` and `Medicine Z`.
- [ ] Read-only **Transfer Proposals** queue view displays donor/recipient pre- and post-transfer `daysOfSupply` bars, **Batch** IDs, constraint-check badges, and counterfactual **Decision Briefings**.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (cold-chain blocks, short-expiry rejections, donor-safety guard, 3-**Facility** matches), and Playwright CLI smoke test viewing proposals pass.
