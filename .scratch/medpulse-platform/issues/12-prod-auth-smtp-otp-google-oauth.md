# 12: Prod Auth (`AUTH_MODE=prod` SMTP OTP, Google OAuth & Role Allowlists)

**What to build:** When `AUTH_MODE=prod`, demo login cards/endpoints are completely disabled, production environment variables (`SMTP_*`, `GOOGLE_*`, `PROD_DIRECTOR_EMAILS`, `PROD_OFFICER_EMAILS`, `PROD_DEFAULT_ROLE`) are validated at startup, and operators authenticate via real SMTP-delivered numeric OTP codes or Google OAuth 2.0 Authorization Code flow mapped to RBAC roles.

**Blocked by:** 02 (Demo Auth, Sessions & RBAC)

**Status:** ready-for-agent

- [ ] `AUTH_MODE=prod` Zod schema validates required `SESSION_SECRET`, `SMTP_*`, `GOOGLE_*`, and `PROD_*` allowlist env vars at startup (documented in `.env.example`), failing fast if missing—never loaded or required when `AUTH_MODE=demo`.
- [ ] Demo login endpoints return `403`/`404` and demo quick-login cards are hidden when `AUTH_MODE=prod`.
- [ ] Email OTP flow generates cryptographically random 6-digit codes stored hashed with TTL (`OTP_TTL_SECONDS`) and verification attempt limits, sending emails via `nodemailer` SMTP transport.
- [ ] Google OAuth 2.0 flow verifies CSRF `state` cookie, exchanges authorization code for verified user email/profile, maps role via `PROD_DIRECTOR_EMAILS` / `PROD_OFFICER_EMAILS` / `PROD_DEFAULT_ROLE`, and issues the standard signed HTTP-only session cookie.
- [ ] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (startup fail-fast on missing prod vars, demo-endpoint block in prod, OTP expiry/lockout/success with mocked SMTP transport, Google OAuth state + role allowlist mapping with mocked token/userinfo fetch), and Playwright CLI smoke test verifying `prod` login screen (OTP + Google buttons, no demo cards) pass.
