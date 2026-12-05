# 13: Cross-Slice Regression, A11y/Design Audit & Demo Script

**What to build:** Final full-system verification combining cross-slice Playwright CLI round-trips, static & test gates (`tsc --noEmit`, ESLint, complete Vitest suite), an `/impeccable` UI/accessibility audit across desktop and narrow viewports, and a concise `DEMO.md` walkthrough guide.

**Blocked by:** 07 (Interactive Network Flow Map), 10 (Disruption Shock Injector & 6-Facility Regional Grid), 11 (Flat CSV & Hierarchical JSON Import/Export), 12 (Prod Auth)

**Status:** ready-for-agent

- [ ] Full Playwright CLI cross-slice regression passes end-to-end: demo RBAC sign-in -> 3-facility classic demo check -> approve/modify transfer -> approve PO -> advance `+3d` -> inject Route Disruption shock -> switch to 6-facility preset -> CSV export & import round-trip.
- [ ] `/impeccable` Operate-mode design & a11y pass verifies keyboard navigation, native `<dialog>` focus/backdrop behavior, `@container` responsive table stacking, tabular numerals, color contrast, and zero console/network errors.
- [ ] `tsc --noEmit`, ESLint, full Vitest suite, and production `vite build` all pass with zero warnings/errors.
- [ ] `DEMO.md` and `PROGRESS.md` finalized with complete setup instructions (`.env.example` for both `demo` and `prod` modes) and demo script.
- [ ] Atomic conventional commits verified across local Git history.
