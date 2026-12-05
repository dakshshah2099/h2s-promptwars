# MedPulse AI — Demo & Configuration Guide

## Quickstart (`AUTH_MODE=demo`, zero external keys)

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

### 5-Minute Live Demo Script

1. **Sign In & RBAC**:
   - Click **Regional Director** (`director@medpulse.local`) for full operational permissions (or test **Facility Pharmacist** to see read-only RBAC enforcement).
2. **Classic 3-Facility Scenario (`classic-3-facility`)**:
   - **Overview**: Note **Facility A** is predicted to run out of **Medicine X** in `~4.0` days (`5` units vs `~1.25/day`), while **Facility B** holds `100` units of **Medicine X** (`24` units of Batch `B-X-01` will expire on Day `18` before local consumption).
   - Inspect the **Network Redistribution Flow Map** and **14-Day Predictive Depletion Curve**.
3. **Smart Redistribution & Approval**:
   - Open **Redistribution**: review the top-ranked `Facility B -> Facility A` proposal (`Batch B-X-01`), constraint checks (`Cold Chain OK`, `Shelf-Life OK`, `Donor Safe`), and counterfactual impact.
   - Click **Modify** or **Approve** to dispatch units immediately into **Active In-Transit Shipments**.
4. **Time-Step Simulation**:
   - Click `+3d` in the top command bar to advance to **Day 3**. Watch the in-transit shipment arrive at Facility A, FEFO consumption deplete stock, and forecasts recalculate.
5. **Procurement Netting**:
   - Open **Procurement**: see how pending/in-transit transfers offset external purchase orders (`-Xu saved`), or reject a transfer to watch the PO quantity recalculate upward automatically.
6. **6-Facility Regional Grid & Shock Injection**:
   - Switch the header preset to `regional-6-facility` (`Central Medical Depot`, cold-chain `Insulin Glargine` & `Oxytocin`, 6 facilities).
   - Click **Shock** to inject a `Demand Spike`, `Supplier Delay`, or `Route Disruption` (`+2d` delay on active in-transit shipments).
7. **CSV / JSON Import & Export**:
   - Click **Import / Export** to download a flat CSV template, export the full JSON report, or upload custom batch datasets.

---

## Production Mode (`AUTH_MODE=prod`)

Set `AUTH_MODE=prod` and configure all required variables in `.env` (see `.env.example`):
- `SESSION_SECRET` (custom, >= 16 characters)
- Google SMTP with App Password: `SMTP_USER`, `SMTP_PASS` (defaults to `smtp.gmail.com:465` TLS; optional `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `OTP_TTL_SECONDS`)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- `PROD_DIRECTOR_EMAILS`, `PROD_OFFICER_EMAILS`, `PROD_DEFAULT_ROLE`
- `AUTO_MIGRATE=true|false`, `AUTO_SEED=true|false`
