# 02: Demo Auth, Sessions & RBAC

**What to build:** In `AUTH_MODE=demo`, operators sign in using either one-click cards for three pre-seeded roles (`Regional Director`, `Supply Officer`, `Facility Pharmacist`) or email/password credentials, stay signed in across reloads via signed HTTP-only cookies, and see role-appropriate permissions enforced on both the API and UI.

**Blocked by:** 01 (Workspace, Tooling, Minimal Env, Migrations, Health & App Shell)

**Status:** ready-for-agent

- [ ] Three pre-seeded demo operator accounts (`Regional Director`, `Supply Officer`, `Facility Pharmacist`) seeded when `AUTO_SEED=true` and `AUTH_MODE=demo`, with `crypto.scrypt` password hashes and timing-safe verification.
- [ ] Signed HTTP-only session cookies issued on login and cleared on logout; unauthenticated requests to protected endpoints return `401`.
- [ ] RBAC middleware enforces role permissions (`DIRECTOR` full access, `OFFICER` operational approvals and simulation stepping, `PHARMACIST` read-only with `403` on mutations), and UI displays the signed-in operator's name and role badge while disabling unauthorized actions.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (login/logout, invalid credentials, `401`/`403` RBAC checks), and Playwright CLI smoke test (sign in across roles, reload persistence, sign out) pass.
