# 07: Interactive Network Flow Map

**What to build:** An interactive SVG network flow map on the Overview screen visualizing every **Facility** node, stockout/expiry risk rings, active **Transport Routes**, and directional arcs for pending **Transfer Proposals** and **In-Transit Shipments** with click-to-inspect details.

**Blocked by:** 05 (Redistribution Optimizer & Read-Only Transfer Proposals)

**Status:** resolved

- [x] SVG network diagram renders **Facility** nodes with status color rings (critical shortage, expiry warning, healthy/surplus) and clean spatial layout supporting both 3-**Facility** and multi-**Facility** networks.
- [x] Directional arcs distinguish pending **Transfer Proposals** from active **In-Transit Shipments** (plus disrupted routes when applicable), displaying medicine/unit labels and transit days.
- [x] Clicking or focusing a **Facility** node or transfer arc highlights its connected flows and displays a concise summary card linking directly to the relevant inventory or proposal row.
- [x] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (graph layout/selector smoke test if applicable), and Playwright CLI smoke test verifying node/arc rendering and node selection pass.
