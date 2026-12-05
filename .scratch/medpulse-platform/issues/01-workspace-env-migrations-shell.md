# 01: Workspace, Tooling, Minimal Env, Migrations, Health & App Shell

**What to build:** A bootable unified TypeScript workspace where an operator or developer starts the app with one command, sees a clean Clinical Precision shell backed by a live health endpoint, and has strict static checks, unit tests, browser smoke tests, local Git commits, and a markdown progress tracker ready for every subsequent slice.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] Unified TypeScript workspace configured with Vite, React, Tailwind CSS, Hono Node server, TypeScript, ESLint, Vitest, Playwright CLI, local Git repo, and `PROGRESS.md`.
- [x] Minimal environment configuration validated on boot via Zod (`PORT`, `APP_URL`, `DATA_FILE_PATH`, `AUTO_MIGRATE`, `AUTO_SEED`, `DEFAULT_SCENARIO`, `AUTH_MODE`, `SESSION_SECRET`) with `.env.example` documented—no unused `SMTP_*` or `GOOGLE_*` variables loaded yet.
- [x] Versioned JSON store startup respects `AUTO_MIGRATE` (migrates older schema versions forward automatically when `true`, fails fast when `false` on mismatch) and `AUTO_SEED` (initializes empty store cleanly when `true`).
- [x] Health endpoint reports store version, active `AUTH_MODE`, and readiness; app shell renders cleanly in the Clinical Precision Operate-mode theme.
- [x] Definition of Done verified: `tsc --noEmit`, ESLint, Vitest (env validation + migration/seed behavior), and Playwright CLI smoke test loading the app shell pass.
