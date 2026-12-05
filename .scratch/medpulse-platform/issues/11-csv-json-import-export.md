# 11: Flat CSV & Hierarchical JSON Import/Export

**What to build:** Operators can export the full network intelligence report (inventory **Batches**, **Transfer Proposals**, **Procurement Recommendations**, audit log) as CSV or JSON, and `DIRECTOR` operators can upload custom flat CSV or hierarchical JSON snapshots via a native `<dialog>` with downloadable templates, Zod row-level validation, and a `Replace Active Network` vs. `Upsert Batches` mode toggle.

**Blocked by:** 08 (Intelligent Procurement Planning with Redistribution Netting)

**Status:** ready-for-agent

- [ ] Native `<dialog>` Import/Export modal exposes downloadable flat CSV and hierarchical JSON templates plus export buttons for CSV and JSON reports.
- [ ] Flat **Batch**-level CSV parser accepts scalar daily demand or semicolon-separated `dailyHistory`, auto-generates default bidirectional **Transport Routes** between parsed **Facilities** when routes are absent, and returns clear row-level Zod validation errors on malformed uploads.
- [ ] Import mode selector supports `Replace Active Network` (default) and `Upsert Batches` (updates/adds **Batches** inside existing **Facilities** without wiping routes or history); `DIRECTOR`-only import guard (`403` for other roles) and audit logging on completion.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (CSV/JSON validation error cases, replace vs. upsert behavior, auto-route generation, export round-trip), and Playwright CLI smoke test exporting and re-importing a CSV pass.
