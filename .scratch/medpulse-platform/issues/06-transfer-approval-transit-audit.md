# 06: Transfer Approval Workflow, In-Transit Shipments & Shared Audit Service

**What to build:** Authorized personnel (`DIRECTOR`, `OFFICER`) can **Approve**, **Modify Quantity** (via native `<dialog>` with live constraint re-validation), or **Reject** any **Transfer Proposal**—deducting donor **Batches** in **FEFO** order into an **In-Transit Shipment** arriving after `transitDays`—while recording every decision via a reusable shared Audit Trail service.

**Blocked by:** 05 (Redistribution Optimizer & Read-Only Transfer Proposals)

**Status:** ready-for-agent

- [ ] Shared Audit Trail service created and persisted in the store, capturing timestamp/simDay, authenticated operator identity and role, action type, target entity, and structured summary.
- [ ] Approving a **Transfer Proposal** deducts exact units from the donor's target **Batch** (or **FEFO** batches), creates an **In-Transit Shipment** scheduled to arrive at `currentSimDay + route.transitDays`, and updates recipient projected coverage immediately.
- [ ] Modifying transfer quantity inside a native `<dialog>` (`showModal()`, `overscroll-behavior: contain`) re-validates route capacity, donor safety, and shelf-life viability before confirming; rejecting records an optional reason and excludes that pairing from immediate re-proposal until state changes.
- [ ] RBAC blocks `PHARMACIST` users (`403` on API, disabled controls in UI); UI displays Active **In-Transit Shipments** and a chronological Audit Log view.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (FEFO donor deduction, invalid quantity rejection, RBAC `403`, audit entry creation), and Playwright CLI smoke test (approve & modify proposal, verify **In-Transit Shipment** and audit log entry) pass.
