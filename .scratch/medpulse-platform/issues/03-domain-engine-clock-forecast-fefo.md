# 03: Domain Engine (Simulated Clock, Holt Forecasting, FEFO & Expiry Calculations)

**What to build:** Pure deterministic TypeScript intelligence functions operating strictly against an explicit `currentSimDay` simulated clock, delivering Damped Holt demand forecasting, day-by-day **FEFO** **Batch** depletion, **At-Risk Stock** and **Usable Stock** calculations, causal **Decision Briefings** for shortages and expiry waste, and the preloaded 3-**Facility** classic demo dataset (`Facility A`, `Facility B`, `Facility C` with `Medicine X`, `Medicine Y`, `Medicine Z`).

**Blocked by:** 01 (Workspace, Tooling, Minimal Env, Migrations, Health & App Shell)

**Status:** ready-for-agent

- [ ] All forecasting, expiry, and `daysOfSupply` functions accept an explicit `currentSimDay` simulated clock parameter with zero dependence on wall-clock `Date.now()`.
- [ ] Damped Holt double exponential smoothing ($\alpha = 0.35, \beta = 0.15, \phi = 0.92$) computes baseline level, demand trend %, residual volatility ($\sigma$), and 14-day confidence intervals from historical consumption.
- [ ] Day-by-day **FEFO** depletion simulation identifies **At-Risk Stock**, **Usable Stock**, projected waste cost, urgency tiers, and exact `daysOfSupply` accounting for mid-horizon **Batch** expirations.
- [ ] Classic 3-**Facility** demo dataset reproduces Facility A running out of `Medicine X` (`5` units) in `~4.0` days (`CRITICAL`) and Facility B holding `100` units of `Medicine X` with an expiring **Batch** containing **At-Risk Stock** before local consumption, plus structured causal **Decision Briefings**.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, and thorough Vitest suite covering Holt trends, FEFO expiry cutoffs, simulated clock shifts, and exact 3-**Facility** assertions pass (pure engine slice; no UI smoke required).
