# Codebase Hardening & Efficiency — Spec

Status: ready-for-agent

## Recorded Decisions

1. **Pharmacist Facility Scoping (`PHARMACIST`)**:
   - `hasFacilityAccess` is fail-closed: `PHARMACIST` without `facilityId` is denied (`403`).
   - `GET /api/dashboard` and `GET /api/export` filter dataset/audit/intelligence to `actor.facilityId` for `PHARMACIST` (and `PHARMACIST` without `facilityId` gets `403`).
   - `POST /api/ai/copilot` and `POST /api/ai/enrich` respect facility scoping (or filter context to `actor.facilityId` for `PHARMACIST`).
2. **AI Copilot Confirmation Default**:
   - `POST /api/ai/copilot` defaults `requireConfirmation` to `true` for state-mutating commands, requiring `/api/ai/copilot/confirm` to execute them.
3. **Architecture & Route Modularization**:
   - Prioritize Security + Efficiency fixes with minimal, surgical changes (`ponytail` mode).
   - Extract shared helpers/middleware cleanly only where duplication or >1,700-line `server/app.ts` readability genuinely benefits, without over-engineering or breaking existing exports/tests.

## Scope

### 1. Security & Auth
- **Approval Privilege Escalation**: `POST /api/users/:id/approve` must require `target.status === 'PENDING'` and block `OFFICER` from modifying `DIRECTOR` users.
- **Fail-Closed Facility Scoping**: `hasFacilityAccess` fails closed; `/api/dashboard`, `/api/export`, `/api/ai/copilot`, `/api/ai/enrich` enforce `PHARMACIST` facility scoping.
- **Stateless/Worker-Safe OTP & Rate Limiting**: Persist OTP records in `Store` (`otpTokens` / `otp_tokens` table) with 60s email cooldown; add lightweight per-IP sliding-window rate limiter on `/api/auth/*`, `/api/import`, and `/api/ai/*`.
- **CSV Formula Injection**: Escape leading `=`, `+`, `-`, `@`, `\t`, `\r` in `exportDatasetCsv` (`Papa.unparse(rows, { escapeFormulae: true })`).
- **Session Validation & Revocation**: Validate `TokenPayload` with Zod in `verifySessionToken`; verify user exists & `status === 'ACTIVE'` in `requireAuth` (or `getAuthenticatedUser` with store check where async auth middleware runs).
- **Import & Sync Bounds**: Cap `importSchema.content` (1 MB), `datasetSchema` arrays / CSV rows, and `integrationSyncSchema` arrays; validate `facilityId`/`medicineId` existence in `/api/integrations/sync`.
- **Registration Hardening**: `POST /api/auth/register` returns uniform `202` (no email enumeration) and ignores client-supplied `facilityId`.
- **Constant-Time API Key Comparison**: Use `crypto.timingSafeEqual` (via SHA-256 digests) in `/api/integrations/sync`.
- **Google OAuth & SMTP Hardening**: Require `profile.verified_email === true` in `exchangeGoogleCode`; set `secure` flag on `medpulse_oauth_state` when `APP_URL` is `https://`; strip `[\r\n]` in SMTP headers and dot-stuff body in `sendGoogleSmtpMail`.
- **Security Headers & CSRF**: Add Hono `secureHeaders()` and `Origin`/`Referer` check on cookie-authenticated mutations; sanitize `502` upstream AI errors; add `AbortSignal.timeout(5000)` to `dispatchCriticalAlerts`.

### 2. Efficiency & Persistence
- **Incremental DB Writes & Concurrency**:
  - Add `mutateState` to `Store` (`BEGIN IMMEDIATE` in SQLite `store.ts`; optimistic `version` CAS in `d1Store.ts`).
  - Append only new `audit_log` rows instead of `DELETE` + full re-insert; cap `audit_log` reads (`LIMIT 250`); only rewrite `users` when changed.
  - Cache `schemaVersion` in `d1Store.ts` after `ensureInitialized()`; remove redundant `await store.getState()` after `setState` in `server/app.ts`.
  - Reuse cached Hono app in `server/worker.ts` when bindings are unchanged.
- **Engine & Intelligence Caching**:
  - Memoize `analyzeCoreIntelligence` by state key/reference so repeated `GET /api/dashboard` and decision routes avoid duplicate runs.
  - Pre-index `batches`, `consumption`, `routes`, `inTransit`, `proposals`, `scheduledOrders` with `Map`s in `briefings.ts`, `redistribution.ts`, `simulator.ts`, `procurement.ts`.
  - Make `fitDampedHolt.forecastCurve` $O(H)$ and track `totalRemaining` incrementally in `simulateFefoDepletion`.
- **Frontend Bundle & Rendering**:
  - Lazy-load secondary tabs and dialogs in `src/App.tsx` with `React.lazy` + `<Suspense>`.
  - Memoize geometry/status maps in `NetworkFlowMap.tsx` and drive drag pan via `svgGroupRef` + `requestAnimationFrame`.
  - Memoize derived lists in `DepletionChart.tsx` and `OverviewTab.tsx`.
