# Dual Auth Mode (Demo vs. Prod SMTP OTP + Google OAuth)

To support frictionless hackathon/evaluator demos while remaining production-configurable, authentication operates in one of two mutually exclusive modes controlled by `AUTH_MODE` (`demo` or `prod`). In `demo` mode, three pre-seeded operator accounts (`Regional Director`, `Supply Officer`, `Facility Pharmacist`) are available via one-click sign-in or password login; in `prod` mode, demo accounts are disabled and authentication requires real Email OTP delivery over SMTP or Google OAuth 2.0, with role assignment controlled via environment email allowlists.

## Considered Options
- **Demo-only or no authentication**: Simplest code, but cannot enforce RBAC audit attribution or demonstrate production-ready login flows.
- **Prod-only OAuth/SMTP**: Blocks immediate local evaluation when SMTP or Google OAuth credentials are unavailable.

## Consequences
- `AUTH_MODE=prod` validates required `SMTP_*`, `GOOGLE_*`, and `SESSION_SECRET` environment variables at startup and fails fast rather than silently falling back to demo credentials.
- Every state-mutating action records the authenticated operator's identity and role in the audit trail.
