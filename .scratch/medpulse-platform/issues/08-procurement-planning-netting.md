# 08: Intelligent Procurement Planning with Redistribution Netting

**What to build:** **Procurement Recommendations** compute dynamic Reorder Points ($\text{ROP}$) from lead-time demand and volatility-scaled safety buffers while netting out both **In-Transit Shipments** and active pending **Transfer Proposals**, clearly explaining offset reductions and letting authorized personnel (`DIRECTOR`, `OFFICER`) approve purchase orders into scheduled deliveries.

**Blocked by:** 06 (Transfer Approval Workflow, In-Transit Shipments & Shared Audit Service)

**Status:** ready-for-agent

- [ ] Dynamic $\text{ROP} = \hat{d} \cdot L + 1.645 \cdot \sigma \cdot \sqrt{L}$ and order-up-to target calculated per (**Facility**, **Medicine**) against net position (`Usable Stock` + **In-Transit Shipments** + active pending **Transfer Proposals** + scheduled PO deliveries).
- [ ] Explicit offset breakdown shows how much purchase quantity was avoided via pending redistribution; rejecting a **Transfer Proposal** automatically raises the corresponding **Procurement Recommendation**.
- [ ] Flags `EXPEDITE` urgency whenever projected `daysOfSupply < supplierLeadTimeDays`.
- [ ] Authorized approval (`DIRECTOR`, `OFFICER`) creates a scheduled inbound PO arriving at `currentSimDay + supplierLeadTimeDays` and logs via the shared Audit Trail service (`PHARMACIST` receives `403`).
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (ROP safety stock scaling, transfer netting & reject recalculation, expedite flagging, PO approval audit), and Playwright CLI smoke test approving a PO pass.
