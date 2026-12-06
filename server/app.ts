import crypto from 'node:crypto';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { validateTransferQuantity } from '../src/engine/redistribution.js';
import { advanceSimulationDays } from '../src/engine/simulator.js';
import { applyShockEvent } from '../src/engine/shocks.js';
import { exportDatasetCsv, parseAndApplyImport } from '../src/engine/importExport.js';
import {
  confirmTransferReceipt,
  receiveBatch,
  recordDispensing,
} from '../src/engine/operations.js';
import type { IntelligenceSnapshot } from '../src/engine/types.js';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { createRegionalPreset } from '../src/data/regionalPreset.js';
import { appendAuditEntry } from './audit.js';
import { AiRouterService, copilotCommandSchema } from './ai.js';
import { describeCopilotCommand, executeCopilotCommand } from './aiExecutor.js';
import type { AppEnv } from './env.js';
import type { Store } from './store.js';
import {
  clearSessionCookie,
  getAuthenticatedUser,
  hashPassword,
  requireAuth,
  requireRole,
  setSessionCookie,
  verifyPassword,
  type SessionUser,
  type StoredUser,
} from './auth.js';
import {
  OtpManager,
  buildGoogleAuthUrl,
  createDefaultMailer,
  exchangeGoogleCode,
  resolveProdRole,
  type ProdAuthDeps,
} from './prodAuth.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const demoQuickLoginSchema = z.object({
  role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
});

const transferDecisionSchema = z.object({
  action: z.enum(['APPROVE', 'MODIFY', 'REJECT']),
  quantity: z.number().int().positive().optional(),
  note: z.string().max(240).optional(),
});

const stepSchema = z.object({
  days: z.union([z.literal(1), z.literal(3), z.literal(7)]),
});

const scenarioSchema = z.object({
  scenarioId: z.enum(['classic-3-facility', 'regional-6-facility']),
});

const shockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('DEMAND_SPIKE'),
    medicineId: z.string().optional(),
    facilityId: z.string().optional(),
    multiplier: z.number().min(1.1).max(5).optional(),
  }),
  z.object({
    type: z.literal('SUPPLIER_DELAY'),
    medicineId: z.string().min(1),
    extraDays: z.number().int().min(1).max(30).optional(),
  }),
  z.object({
    type: z.literal('ROUTE_DISRUPTION'),
    fromFacilityId: z.string().min(1),
    toFacilityId: z.string().min(1),
  }),
  z.object({
    type: z.literal('BATCH_SPOILAGE'),
    facilityId: z.string().optional(),
    medicineId: z.string().optional(),
    spoilageFraction: z.number().min(0.05).max(1).optional(),
  }),
]);

const importSchema = z.object({
  format: z.enum(['csv', 'json']),
  mode: z.enum(['replace', 'upsert']).default('replace'),
  content: z.string().min(1),
});

const dispenseSchema = z.object({
  facilityId: z.string().min(1),
  medicineId: z.string().min(1),
  quantity: z.number().int().positive(),
  batchId: z.string().optional(),
});

const receiveBatchSchema = z.object({
  facilityId: z.string().min(1),
  medicineId: z.string().min(1),
  batchId: z.string().min(1),
  quantity: z.number().int().positive(),
  expiryDay: z.number().int().positive(),
});

const transferReceiveSchema = z.object({
  receivedQty: z.number().int().positive().optional(),
});

const poReceiveSchema = z.object({
  batchId: z.string().min(1),
  expiryDay: z.number().int().positive(),
});

const integrationSyncSchema = z.object({
  dispensing: z
    .array(
      z.object({
        facilityId: z.string().min(1),
        medicineId: z.string().min(1),
        quantity: z.number().int().positive(),
        batchId: z.string().optional(),
      }),
    )
    .default([]),
  batches: z
    .array(
      z.object({
        facilityId: z.string().min(1),
        medicineId: z.string().min(1),
        batchId: z.string().min(1),
        quantity: z.number().int().positive(),
        expiryDay: z.number().int().positive(),
      }),
    )
    .default([]),
});

const upsertUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80),
  role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
  facilityId: z.string().optional(),
  password: z.string().min(6).optional(),
});

const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80),
  password: z.string().min(6).optional(),
  facilityId: z.string().optional(),
});

const approveUserSchema = z.object({
  role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']).optional(),
  facilityId: z.string().optional(),
});

function isBootstrapAdmin(email: string, env: AppEnv): boolean {
  const norm = email.trim().toLowerCase();
  const dirs = env.PROD_DIRECTOR_EMAILS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const offs = env.PROD_OFFICER_EMAILS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return dirs.includes(norm) || offs.includes(norm);
}

async function resolveOrGateUser(
  store: Store,
  env: AppEnv,
  identity: { email: string; name?: string },
): Promise<{ allowed: boolean; sessionUser?: SessionUser }> {
  const state = await store.getState();
  const emailLower = identity.email.trim().toLowerCase();
  const existing = state.users.find((u) => u.email.toLowerCase() === emailLower);

  if (existing) {
    if (existing.status === 'PENDING') {
      return { allowed: false };
    }
    return {
      allowed: true,
      sessionUser: {
        id: existing.id,
        email: existing.email,
        name: existing.name,
        role: existing.role,
        ...(existing.facilityId ? { facilityId: existing.facilityId } : {}),
      },
    };
  }

  if (isBootstrapAdmin(emailLower, env)) {
    const role = resolveProdRole(emailLower, env);
    const newUser: StoredUser = {
      id: `usr-${crypto.createHash('sha256').update(emailLower).digest('hex').slice(0, 10)}`,
      email: emailLower,
      name: identity.name ?? emailLower.split('@')[0] ?? 'Operator',
      role,
      passwordHash: hashPassword(crypto.randomUUID()),
      status: 'ACTIVE',
    };
    await store.setState({
      ...state,
      users: [...state.users, newUser],
    });
    return {
      allowed: true,
      sessionUser: {
        id: newUser.id,
        email: newUser.email,
        name: newUser.name,
        role: newUser.role,
      },
    };
  }

  const pendingUser: StoredUser = {
    id: `usr-${crypto.createHash('sha256').update(emailLower).digest('hex').slice(0, 10)}`,
    email: emailLower,
    name: identity.name ?? emailLower.split('@')[0] ?? 'Applicant',
    role: env.PROD_DEFAULT_ROLE,
    passwordHash: hashPassword(crypto.randomUUID()),
    status: 'PENDING',
  };
  const nextAudit = appendAuditEntry(
    state.auditLog,
    state.currentSimDay,
    { id: pendingUser.id, email: pendingUser.email, name: pendingUser.name, role: pendingUser.role },
    'USER_UPDATED',
    pendingUser.id,
    `Registration requested by ${emailLower}; awaiting Director/Officer approval`,
  );
  await store.setState({
    ...state,
    users: [...state.users, pendingUser],
    auditLog: nextAudit,
  });
  return { allowed: false };
}

function hasFacilityAccess(actor: SessionUser, facilityId: string): boolean {
  if (actor.role !== 'PHARMACIST' || !actor.facilityId) return true;
  return actor.facilityId === facilityId;
}

async function dispatchCriticalAlerts(
  env: AppEnv,
  intelligence: IntelligenceSnapshot,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!env.ALERT_WEBHOOK_URL) return;
  const criticalBriefings = intelligence.briefings.filter((b) => b.severity === 'CRITICAL');
  if (criticalBriefings.length === 0) return;

  try {
    await fetchImpl(env.ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'medpulse-ai',
        simDay: intelligence.currentSimDay,
        kpis: intelligence.kpis,
        criticalAlerts: criticalBriefings.slice(0, 10).map((b) => ({
          id: b.id,
          category: b.category,
          title: b.title,
          affectedScope: b.affectedScope,
          recommendedAction: b.recommendedAction,
        })),
      }),
    });
  } catch {
    // Outbound webhook failures must never block operational state transitions
  }
}

export function createApp(
  env: AppEnv,
  store: Store,
  prodDeps: ProdAuthDeps & { aiFetchImpl?: typeof fetch } = {},
): Hono {
  const app = new Hono();
  const aiRouter = new AiRouterService(env, prodDeps.aiFetchImpl);
  const otpManager =
    env.AUTH_MODE === 'prod'
      ? new OtpManager(env, prodDeps.sendOtpMail ?? createDefaultMailer(env))
      : null;

  app.get('/api/health', async (c) => {
    const state = await store.getState();
    return c.json({
      status: 'ok',
      schemaVersion: state.schemaVersion,
      authMode: env.AUTH_MODE,
      defaultScenario: env.DEFAULT_SCENARIO,
      scenarioId: state.scenarioId,
      currentSimDay: state.currentSimDay,
      aiConfigured: aiRouter.isConfigured,
      llmModel: env.LLM_MODEL,
    });
  });

  app.get('/api/auth/me', (c) => {
    const user = getAuthenticatedUser(c, env);
    if (!user) {
      return c.json({ authenticated: false, authMode: env.AUTH_MODE, user: null }, 401);
    }
    return c.json({ authenticated: true, authMode: env.AUTH_MODE, user });
  });

  app.post('/api/auth/login', async (c) => {
    if (env.AUTH_MODE !== 'demo') {
      return c.json({ error: 'Password login is disabled in prod mode' }, 403);
    }
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid email or password format' }, 400);
    }

    const userRecord = (await store.getState()).users.find(
      (u) => u.email.toLowerCase() === parsed.data.email.toLowerCase(),
    );
    if (!userRecord || !verifyPassword(parsed.data.password, userRecord.passwordHash)) {
      return c.json({ error: 'Invalid email or password' }, 401);
    }
    if (userRecord.status === 'PENDING') {
      return c.json(
        {
          error: 'Your account is awaiting approval by a Director or Officer.',
          status: 'PENDING_APPROVAL',
        },
        403,
      );
    }

    const sessionUser: SessionUser = {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role,
      ...(userRecord.facilityId ? { facilityId: userRecord.facilityId } : {}),
    };
    setSessionCookie(c, sessionUser, env);
    return c.json({ user: sessionUser });
  });

  app.post('/api/auth/demo-login', async (c) => {
    if (env.AUTH_MODE !== 'demo') {
      return c.json({ error: 'Demo login is disabled in prod mode' }, 403);
    }
    const parsed = demoQuickLoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid role selection' }, 400);
    }

    const userRecord = (await store.getState()).users.find((u) => u.role === parsed.data.role);
    if (!userRecord) {
      return c.json({ error: 'Demo user not seeded' }, 404);
    }

    const sessionUser: SessionUser = {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role,
      ...(userRecord.facilityId ? { facilityId: userRecord.facilityId } : {}),
    };
    setSessionCookie(c, sessionUser, env);
    return c.json({ user: sessionUser });
  });

  app.post('/api/auth/logout', (c) => {
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  app.post('/api/auth/otp/request', async (c) => {
    if (env.AUTH_MODE !== 'prod' || !otpManager) {
      return c.json({ error: 'OTP auth is only enabled in prod mode' }, 403);
    }
    const parsed = z.object({ email: z.string().email() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Valid email is required' }, 400);
    }
    await otpManager.requestOtp(parsed.data.email);
    return c.json({ ok: true, ttlSeconds: env.OTP_TTL_SECONDS });
  });

  app.post('/api/auth/otp/verify', async (c) => {
    if (env.AUTH_MODE !== 'prod' || !otpManager) {
      return c.json({ error: 'OTP auth is only enabled in prod mode' }, 403);
    }
    const parsed = z
      .object({ email: z.string().email(), code: z.string().min(4).max(12) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Email and verification code are required' }, 400);
    }
    const result = otpManager.verifyOtp(parsed.data.email, parsed.data.code);
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }
    const gate = await resolveOrGateUser(store, env, {
      email: result.user.email,
      name: result.user.name,
    });
    if (!gate.allowed || !gate.sessionUser) {
      return c.json(
        {
          error: 'Registration submitted. Please wait for a Director or Officer to approve your account.',
          status: 'PENDING_APPROVAL',
        },
        403,
      );
    }
    setSessionCookie(c, gate.sessionUser, env);
    return c.json({ user: gate.sessionUser });
  });

  app.post('/api/auth/register', async (c) => {
    const parsed = registerSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Valid email and name are required' }, 400);
    }
    const state = await store.getState();
    const emailLower = parsed.data.email.trim().toLowerCase();
    const existing = state.users.find((u) => u.email.toLowerCase() === emailLower);
    if (existing) {
      if (existing.status === 'PENDING') {
        return c.json(
          {
            status: 'PENDING_APPROVAL',
            message: 'Your registration is already pending approval by a Director or Officer.',
          },
          202,
        );
      }
      return c.json({ error: 'Account is already registered and active.' }, 409);
    }

    const pendingUser: StoredUser = {
      id: `user-${crypto.randomUUID().slice(0, 8)}`,
      email: emailLower,
      name: parsed.data.name.trim(),
      role: env.PROD_DEFAULT_ROLE,
      passwordHash: hashPassword(parsed.data.password ?? crypto.randomUUID()),
      ...(parsed.data.facilityId ? { facilityId: parsed.data.facilityId } : {}),
      status: 'PENDING',
    };
    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      { id: pendingUser.id, email: pendingUser.email, name: pendingUser.name, role: pendingUser.role },
      'USER_UPDATED',
      pendingUser.id,
      `Registration requested by ${emailLower}; awaiting Director/Officer approval`,
    );
    await store.setState({
      ...state,
      users: [...state.users, pendingUser],
      auditLog: nextAudit,
    });

    return c.json(
      {
        status: 'PENDING_APPROVAL',
        message: 'Registration submitted. Please wait for a Director or Officer to approve your account.',
      },
      202,
    );
  });

  app.get('/api/auth/google/start', (c) => {
    if (env.AUTH_MODE !== 'prod') {
      return c.json({ error: 'Google OAuth is only enabled in prod mode' }, 403);
    }
    const state = crypto.randomBytes(16).toString('hex');
    setCookie(c, 'medpulse_oauth_state', state, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: 600,
    });
    return c.redirect(buildGoogleAuthUrl(env, state));
  });

  app.get('/api/auth/google/callback', async (c) => {
    if (env.AUTH_MODE !== 'prod') {
      return c.json({ error: 'Google OAuth is only enabled in prod mode' }, 403);
    }
    const stateParam = c.req.query('state') ?? '';
    const code = c.req.query('code') ?? '';
    const cookieState = getCookie(c, 'medpulse_oauth_state') ?? '';
    deleteCookie(c, 'medpulse_oauth_state', { path: '/' });

    if (
      !stateParam ||
      !cookieState ||
      stateParam.length !== cookieState.length ||
      !crypto.timingSafeEqual(Buffer.from(stateParam), Buffer.from(cookieState))
    ) {
      return c.json({ error: 'Invalid OAuth state' }, 400);
    }
    if (!code) {
      return c.json({ error: 'Missing OAuth authorization code' }, 400);
    }

    const profile = await exchangeGoogleCode(env, code, prodDeps.fetchImpl);
    const gate = await resolveOrGateUser(store, env, {
      email: profile.email,
      name: profile.name,
    });
    if (!gate.allowed || !gate.sessionUser) {
      const targetUrl = new URL(env.APP_URL);
      targetUrl.searchParams.set('authError', 'pending_approval');
      return c.redirect(targetUrl.toString());
    }
    setSessionCookie(c, gate.sessionUser, env);
    return c.redirect(env.APP_URL);
  });

  app.get('/api/dashboard', requireAuth(env), async (c) => {
    const state = await store.getState();
    const intelligence = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    return c.json({
      scenarioId: state.scenarioId,
      currentSimDay: state.currentSimDay,
      dataset: state.dataset,
      inTransit: state.inTransit,
      scheduledOrders: state.scheduledOrders,
      auditLog: state.auditLog,
      intelligence,
    });
  });

  app.post(
    '/api/transfers/:id/decide',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const proposalId = c.req.param('id');
      const parsed = transferDecisionSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'Invalid transfer decision payload' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const snapshot = analyzeCoreIntelligence(
        state.dataset,
        state.inTransit,
        state.rejectedPairs,
      );
      const proposal = snapshot.proposals.find((p) => p.id === proposalId);
      if (!proposal) {
        return c.json({ error: 'Transfer proposal not found or already resolved' }, 404);
      }

      if (parsed.data.action === 'REJECT') {
        const pairKey = `${proposal.fromFacilityId}::${proposal.toFacilityId}::${proposal.medicineId}`;
        const nextAudit = appendAuditEntry(
          state.auditLog,
          state.currentSimDay,
          actor,
          'TRANSFER_REJECTED',
          proposal.id,
          `Rejected ${proposal.quantity}u ${proposal.medicineName} (${proposal.fromFacilityName} -> ${proposal.toFacilityName})${parsed.data.note ? `: ${parsed.data.note}` : ''}`,
        );
        await store.setState({
          ...state,
          rejectedPairs: [...state.rejectedPairs, pairKey],
          auditLog: nextAudit,
        });
      } else {
        const requestedQty =
          parsed.data.action === 'MODIFY'
            ? (parsed.data.quantity ?? proposal.quantity)
            : proposal.quantity;
        const med = state.dataset.medicines.find((m) => m.id === proposal.medicineId);
        if (!med) return c.json({ error: 'Medicine not found' }, 404);

        const check = validateTransferQuantity(
          state.dataset,
          snapshot.forecasts,
          proposal,
          requestedQty,
          med,
          state.inTransit,
        );
        if (!check.valid) {
          return c.json({ error: check.reason ?? 'Transfer constraint violated' }, 400);
        }

        let batchExpiry = state.currentSimDay + 30;
        const updatedBatches = state.dataset.batches
          .map((b) => {
            if (b.id === proposal.batchId) {
              batchExpiry = b.expiryDay;
              return { ...b, quantity: b.quantity - requestedQty };
            }
            return b;
          })
          .filter((b) => b.quantity > 0);

        const shipment = {
          id: `shp-${crypto.randomUUID().slice(0, 8)}`,
          proposalId: proposal.id,
          fromFacilityId: proposal.fromFacilityId,
          fromFacilityName: proposal.fromFacilityName,
          toFacilityId: proposal.toFacilityId,
          toFacilityName: proposal.toFacilityName,
          medicineId: proposal.medicineId,
          medicineName: proposal.medicineName,
          batchId: proposal.batchId,
          quantity: requestedQty,
          expiryDay: batchExpiry,
          dispatchedDay: state.currentSimDay,
          arrivalDay: state.currentSimDay + proposal.transitDays,
          delayedDays: 0,
        };

        const actionType =
          parsed.data.action === 'MODIFY' ? 'TRANSFER_MODIFIED' : 'TRANSFER_APPROVED';
        const nextAudit = appendAuditEntry(
          state.auditLog,
          state.currentSimDay,
          actor,
          actionType,
          shipment.id,
          `${actionType === 'TRANSFER_MODIFIED' ? 'Modified & approved' : 'Approved'} ${requestedQty}u ${proposal.medicineName} from ${proposal.fromFacilityName} to ${proposal.toFacilityName} (Batch ${proposal.batchId}, ETA Day ${shipment.arrivalDay})`,
        );

        await store.setState({
          ...state,
          dataset: { ...state.dataset, batches: updatedBatches },
          inTransit: [...state.inTransit, shipment],
          auditLog: nextAudit,
        });
      }

      const updated = await store.getState();
      const nextIntel = analyzeCoreIntelligence(
        updated.dataset,
        updated.inTransit,
        updated.rejectedPairs,
        updated.scheduledOrders,
      );
      return c.json({
        scenarioId: updated.scenarioId,
        currentSimDay: updated.currentSimDay,
        dataset: updated.dataset,
        inTransit: updated.inTransit,
        scheduledOrders: updated.scheduledOrders,
        auditLog: updated.auditLog,
        intelligence: nextIntel,
      });
    },
  );

  app.post(
    '/api/simulate/step',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const parsed = stepSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'days must be 1, 3, or 7' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const result = advanceSimulationDays(
        state.dataset,
        state.inTransit,
        state.scheduledOrders,
        parsed.data.days,
      );

      const nextAudit = appendAuditEntry(
        state.auditLog,
        result.dataset.currentSimDay,
        actor,
        'SIM_STEPPED',
        `day-${result.dataset.currentSimDay}`,
        `Advanced +${parsed.data.days}d to Day ${result.dataset.currentSimDay} (delivered ${result.deliveredShipments} transfers, ${result.deliveredOrders} POs; expired ${result.expiredUnits}u)`,
      );

      await store.setState({
        ...state,
        currentSimDay: result.dataset.currentSimDay,
        dataset: result.dataset,
        inTransit: result.inTransit,
        scheduledOrders: result.scheduledOrders,
        rejectedPairs: [],
        auditLog: nextAudit,
      });

      const updated = await store.getState();
      const nextIntel = analyzeCoreIntelligence(
        updated.dataset,
        updated.inTransit,
        updated.rejectedPairs,
        updated.scheduledOrders,
      );
      return c.json({
        scenarioId: updated.scenarioId,
        currentSimDay: updated.currentSimDay,
        dataset: updated.dataset,
        inTransit: updated.inTransit,
        scheduledOrders: updated.scheduledOrders,
        auditLog: updated.auditLog,
        intelligence: nextIntel,
      });
    },
  );

  app.post('/api/scenario/reset', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const state = await store.getState();
    const actor = c.get('user');
    const dataset =
      state.scenarioId === 'regional-6-facility'
        ? createRegionalPreset()
        : createClassicPreset();
    const nextAudit = appendAuditEntry(
      state.auditLog,
      0,
      actor,
      'SCENARIO_CHANGED',
      state.scenarioId,
      `Reset simulation to ${state.scenarioId} Day 0 baseline`,
    );

    await store.setState({
      ...state,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });

    const updated = await store.getState();
    const nextIntel = analyzeCoreIntelligence(
      updated.dataset,
      updated.inTransit,
      updated.rejectedPairs,
      updated.scheduledOrders,
    );
    return c.json({
      scenarioId: updated.scenarioId,
      currentSimDay: updated.currentSimDay,
      dataset: updated.dataset,
      inTransit: updated.inTransit,
      scheduledOrders: updated.scheduledOrders,
      auditLog: updated.auditLog,
      intelligence: nextIntel,
    });
  });

  app.post('/api/import', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const parsed = importSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid import payload', errors: ['Invalid request body'] }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const result = parseAndApplyImport(
      parsed.data.format,
      parsed.data.mode,
      parsed.data.content,
      state.dataset,
    );

    if (!result.ok) {
      return c.json({ error: result.errors[0] ?? 'Validation failed', errors: result.errors }, 400);
    }

    const nextAudit = appendAuditEntry(
      state.auditLog,
      result.dataset.currentSimDay,
      actor,
      'DATASET_IMPORTED',
      `${parsed.data.format}-${parsed.data.mode}`,
      result.summary,
    );

    await store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = await store.getState();
    const nextIntel = analyzeCoreIntelligence(
      updated.dataset,
      updated.inTransit,
      updated.rejectedPairs,
      updated.scheduledOrders,
    );
    return c.json({
      scenarioId: updated.scenarioId,
      currentSimDay: updated.currentSimDay,
      dataset: updated.dataset,
      inTransit: updated.inTransit,
      scheduledOrders: updated.scheduledOrders,
      auditLog: updated.auditLog,
      intelligence: nextIntel,
    });
  });

  app.get('/api/export', requireAuth(env), async (c) => {
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = await store.getState();

    if (format === 'csv') {
      const csv = exportDatasetCsv(state.dataset);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="medpulse-inventory.csv"',
        },
      });
    }

    const intelligence = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    return new Response(
      JSON.stringify(
        {
          scenarioId: state.scenarioId,
          currentSimDay: state.currentSimDay,
          dataset: state.dataset,
          inTransit: state.inTransit,
          scheduledOrders: state.scheduledOrders,
          auditLog: state.auditLog,
          intelligence,
        },
        null,
        2,
      ),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="medpulse-report.json"',
        },
      },
    );
  });

  app.post('/api/scenario/load', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const parsed = scenarioSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid scenarioId' }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const dataset =
      parsed.data.scenarioId === 'regional-6-facility'
        ? createRegionalPreset()
        : createClassicPreset();
    const nextAudit = appendAuditEntry(
      state.auditLog,
      0,
      actor,
      'SCENARIO_CHANGED',
      parsed.data.scenarioId,
      `Switched active scenario to ${parsed.data.scenarioId}`,
    );

    await store.setState({
      ...state,
      scenarioId: parsed.data.scenarioId,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });

    const updated = await store.getState();
    const nextIntel = analyzeCoreIntelligence(
      updated.dataset,
      updated.inTransit,
      updated.rejectedPairs,
      updated.scheduledOrders,
    );
    return c.json({
      scenarioId: updated.scenarioId,
      currentSimDay: updated.currentSimDay,
      dataset: updated.dataset,
      inTransit: updated.inTransit,
      scheduledOrders: updated.scheduledOrders,
      auditLog: updated.auditLog,
      intelligence: nextIntel,
    });
  });

  app.post('/api/simulate/shock', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const parsed = shockSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid shock payload' }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const result = applyShockEvent(
      state.dataset,
      state.inTransit,
      state.scheduledOrders,
      parsed.data,
    );
    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      actor,
      'SHOCK_INJECTED',
      parsed.data.type,
      result.summary,
    );

    await store.setState({
      ...state,
      dataset: result.dataset,
      inTransit: result.inTransit,
      scheduledOrders: result.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = await store.getState();
    const nextIntel = analyzeCoreIntelligence(
      updated.dataset,
      updated.inTransit,
      updated.rejectedPairs,
      updated.scheduledOrders,
    );
    return c.json({
      scenarioId: updated.scenarioId,
      currentSimDay: updated.currentSimDay,
      dataset: updated.dataset,
      inTransit: updated.inTransit,
      scheduledOrders: updated.scheduledOrders,
      auditLog: updated.auditLog,
      intelligence: nextIntel,
    });
  });

  app.post(
    '/api/procurement/:id/approve',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const recId = c.req.param('id');
      const state = await store.getState();
      const actor = c.get('user');
      const snapshot = analyzeCoreIntelligence(
        state.dataset,
        state.inTransit,
        state.rejectedPairs,
        state.scheduledOrders,
      );
      const rec = snapshot.procurement.find((p) => p.id === recId);
      if (!rec) {
        return c.json({ error: 'Procurement recommendation not found' }, 404);
      }

      const po = {
        id: `po-${crypto.randomUUID().slice(0, 8)}`,
        recommendationId: rec.id,
        facilityId: rec.facilityId,
        facilityName: rec.facilityName,
        medicineId: rec.medicineId,
        medicineName: rec.medicineName,
        quantity: rec.recommendedOrderQty,
        orderedDay: state.currentSimDay,
        arrivalDay: rec.expectedArrivalDay,
        estimatedCost: rec.estimatedCost,
      };

      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'PO_APPROVED',
        po.id,
        `Approved PO ${po.id} for ${po.quantity}u ${po.medicineName} at ${po.facilityName} ($${po.estimatedCost}, ETA Day ${po.arrivalDay})`,
      );

      await store.setState({
        ...state,
        scheduledOrders: [...state.scheduledOrders, po],
        auditLog: nextAudit,
      });

      const updated = await store.getState();
      const nextIntel = analyzeCoreIntelligence(
        updated.dataset,
        updated.inTransit,
        updated.rejectedPairs,
        updated.scheduledOrders,
      );
      return c.json({
        scenarioId: updated.scenarioId,
        currentSimDay: updated.currentSimDay,
        dataset: updated.dataset,
        inTransit: updated.inTransit,
        scheduledOrders: updated.scheduledOrders,
        auditLog: updated.auditLog,
        intelligence: nextIntel,
      });
    },
  );

  // Protected RBAC probe used for operational permissions verification
  app.post(
    '/api/operations/authorize-check',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    (c) => {
      const user = c.get('user');
      return c.json({ authorized: true, actor: user });
    },
  );

  // Phase 1: Live Operational Transactions (Dispense, Receive Batch, Confirm Transfer, Receive PO)
  app.post(
    '/api/operations/dispense',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const parsed = dispenseSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'Invalid dispensing payload' }, 400);
      }

      const actor = c.get('user');
      if (!hasFacilityAccess(actor, parsed.data.facilityId)) {
        return c.json({ error: 'Forbidden: facility outside your assigned scope' }, 403);
      }

      const state = await store.getState();
      const fac = state.dataset.facilities.find((f) => f.id === parsed.data.facilityId);
      const med = state.dataset.medicines.find((m) => m.id === parsed.data.medicineId);
      if (!fac || !med) {
        return c.json({ error: 'Facility or medicine not found' }, 404);
      }

      const result = recordDispensing(state.dataset, parsed.data);
      if (result.dispensedUnits === 0) {
        return c.json({ error: `No available stock of ${med.name} at ${fac.name}` }, 400);
      }

      const note =
        result.unfulfilledUnits > 0
          ? ` (${result.unfulfilledUnits}u unfulfilled due to insufficient stock)`
          : '';
      const nextAudit = appendAuditEntry(
        state.auditLog,
        result.dataset.currentSimDay,
        actor,
        'STOCK_DISPENSED',
        `${fac.id}:${med.id}`,
        `Dispensed ${result.dispensedUnits}u ${med.name} at ${fac.name}${note}`,
      );

      await store.setState({
        ...state,
        dataset: result.dataset,
        auditLog: nextAudit,
      });

      const updated = await store.getState();
      const nextIntel = analyzeCoreIntelligence(
        updated.dataset,
        updated.inTransit,
        updated.rejectedPairs,
        updated.scheduledOrders,
      );
      await dispatchCriticalAlerts(env, nextIntel, prodDeps.aiFetchImpl);
      return c.json({
        scenarioId: updated.scenarioId,
        currentSimDay: updated.currentSimDay,
        dataset: updated.dataset,
        inTransit: updated.inTransit,
        scheduledOrders: updated.scheduledOrders,
        auditLog: updated.auditLog,
        intelligence: nextIntel,
      });
    },
  );

  app.post(
    '/api/operations/receive-batch',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const parsed = receiveBatchSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'Invalid batch receipt payload' }, 400);
      }

      const actor = c.get('user');
      if (!hasFacilityAccess(actor, parsed.data.facilityId)) {
        return c.json({ error: 'Forbidden: facility outside your assigned scope' }, 403);
      }

      const state = await store.getState();
      const fac = state.dataset.facilities.find((f) => f.id === parsed.data.facilityId);
      const med = state.dataset.medicines.find((m) => m.id === parsed.data.medicineId);
      if (!fac || !med) {
        return c.json({ error: 'Facility or medicine not found' }, 404);
      }

      const nextDataset = receiveBatch(state.dataset, parsed.data);
      const nextAudit = appendAuditEntry(
        state.auditLog,
        nextDataset.currentSimDay,
        actor,
        'BATCH_RECEIVED',
        parsed.data.batchId,
        `Received ${parsed.data.quantity}u ${med.name} (Batch ${parsed.data.batchId}, Exp Day ${parsed.data.expiryDay}) at ${fac.name}`,
      );

      await store.setState({
        ...state,
        dataset: nextDataset,
        auditLog: nextAudit,
      });

      const updated = await store.getState();
      const nextIntel = analyzeCoreIntelligence(
        updated.dataset,
        updated.inTransit,
        updated.rejectedPairs,
        updated.scheduledOrders,
      );
      return c.json({
        scenarioId: updated.scenarioId,
        currentSimDay: updated.currentSimDay,
        dataset: updated.dataset,
        inTransit: updated.inTransit,
        scheduledOrders: updated.scheduledOrders,
        auditLog: updated.auditLog,
        intelligence: nextIntel,
      });
    },
  );

  app.post(
    '/api/transfers/:id/receive',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const shipmentId = c.req.param('id');
      const parsed = transferReceiveSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) {
        return c.json({ error: 'Invalid transfer receipt payload' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const existing = state.inTransit.find((s) => s.id === shipmentId);
      if (!existing) {
        return c.json({ error: 'In-transit shipment not found' }, 404);
      }
      if (!hasFacilityAccess(actor, existing.toFacilityId)) {
        return c.json({ error: 'Forbidden: receiving facility outside your assigned scope' }, 403);
      }

      const res = confirmTransferReceipt(
        state.dataset,
        state.inTransit,
        shipmentId,
        parsed.data.receivedQty,
      );
      const lossNote =
        res.transitLossUnits > 0 ? ` (${res.transitLossUnits}u transit loss recorded)` : '';
      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'TRANSFER_RECEIVED',
        shipmentId,
        `Confirmed delivery of ${res.receivedUnits}u ${existing.medicineName} at ${existing.toFacilityName} from ${existing.fromFacilityName}${lossNote}`,
      );

      await store.setState({
        ...state,
        dataset: res.dataset,
        inTransit: res.inTransit,
        auditLog: nextAudit,
      });

      const updated = await store.getState();
      const nextIntel = analyzeCoreIntelligence(
        updated.dataset,
        updated.inTransit,
        updated.rejectedPairs,
        updated.scheduledOrders,
      );
      return c.json({
        scenarioId: updated.scenarioId,
        currentSimDay: updated.currentSimDay,
        dataset: updated.dataset,
        inTransit: updated.inTransit,
        scheduledOrders: updated.scheduledOrders,
        auditLog: updated.auditLog,
        intelligence: nextIntel,
      });
    },
  );

  app.post(
    '/api/procurement/:id/receive',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const poId = c.req.param('id');
      const parsed = poReceiveSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'batchId and expiryDay are required' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const po = state.scheduledOrders.find((o) => o.id === poId);
      if (!po) {
        return c.json({ error: 'Scheduled purchase order not found' }, 404);
      }
      if (!hasFacilityAccess(actor, po.facilityId)) {
        return c.json({ error: 'Forbidden: facility outside your assigned scope' }, 403);
      }

      const nextDataset = receiveBatch(state.dataset, {
        facilityId: po.facilityId,
        medicineId: po.medicineId,
        batchId: parsed.data.batchId,
        quantity: po.quantity,
        expiryDay: parsed.data.expiryDay,
      });

      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'PO_RECEIVED',
        po.id,
        `Received PO ${po.id}: ${po.quantity}u ${po.medicineName} at ${po.facilityName} (Batch ${parsed.data.batchId}, Exp Day ${parsed.data.expiryDay})`,
      );

      await store.setState({
        ...state,
        dataset: nextDataset,
        scheduledOrders: state.scheduledOrders.filter((o) => o.id !== poId),
        auditLog: nextAudit,
      });

      const updated = await store.getState();
      const nextIntel = analyzeCoreIntelligence(
        updated.dataset,
        updated.inTransit,
        updated.rejectedPairs,
        updated.scheduledOrders,
      );
      return c.json({
        scenarioId: updated.scenarioId,
        currentSimDay: updated.currentSimDay,
        dataset: updated.dataset,
        inTransit: updated.inTransit,
        scheduledOrders: updated.scheduledOrders,
        auditLog: updated.auditLog,
        intelligence: nextIntel,
      });
    },
  );

  // Phase 2: External ERP/POS Integration Sync (Bearer token auth)
  app.post('/api/integrations/sync', async (c) => {
    const expectedKey = env.INTEGRATION_API_KEY.trim();
    const authHeader = c.req.header('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!expectedKey || token !== expectedKey) {
      return c.json({ error: 'Unauthorized integration token' }, 401);
    }

    const parsed = integrationSyncSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid integration sync payload' }, 400);
    }

    const state = await store.getState();
    let nextDataset = state.dataset;
    let totalDispensed = 0;
    let totalBatches = 0;

    for (const d of parsed.data.dispensing) {
      const res = recordDispensing(nextDataset, d);
      nextDataset = res.dataset;
      totalDispensed += res.dispensedUnits;
    }

    for (const b of parsed.data.batches) {
      nextDataset = receiveBatch(nextDataset, b);
      totalBatches += 1;
    }

    const systemActor: SessionUser = {
      id: 'integration-erp',
      email: 'erp-sync@medpulse.local',
      name: 'ERP/POS Integration',
      role: 'DIRECTOR',
    };
    const nextAudit = appendAuditEntry(
      state.auditLog,
      nextDataset.currentSimDay,
      systemActor,
      'INTEGRATION_SYNCED',
      'erp-sync',
      `Synced ${totalDispensed}u dispensed and ${totalBatches} batch receipts from external ERP/POS`,
    );

    await store.setState({
      ...state,
      dataset: nextDataset,
      auditLog: nextAudit,
    });

    const updated = await store.getState();
    const nextIntel = analyzeCoreIntelligence(
      updated.dataset,
      updated.inTransit,
      updated.rejectedPairs,
      updated.scheduledOrders,
    );
    await dispatchCriticalAlerts(env, nextIntel, prodDeps.aiFetchImpl);

    return c.json({
      syncedDispensedUnits: totalDispensed,
      syncedBatches: totalBatches,
      kpis: nextIntel.kpis,
      criticalBriefings: nextIntel.briefings.filter((b) => b.severity === 'CRITICAL').length,
    });
  });

  // Phase 2: Production User & Facility Management (DIRECTOR & OFFICER for approvals; DIRECTOR for edits)
  app.get('/api/users', requireAuth(env), requireRole(['DIRECTOR', 'OFFICER']), async (c) => {
    const state = await store.getState();
    return c.json({
      users: state.users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        facilityId: u.facilityId ?? null,
        status: u.status ?? 'ACTIVE',
      })),
    });
  });

  app.post(
    '/api/users/:id/approve',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const userId = c.req.param('id');
      const parsed = approveUserSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) {
        return c.json({ error: 'Invalid approval payload' }, 400);
      }
      const actor = c.get('user');
      if (parsed.data.role === 'DIRECTOR' && actor.role !== 'DIRECTOR') {
        return c.json({ error: 'Only a DIRECTOR can assign the DIRECTOR role' }, 403);
      }

      const state = await store.getState();
      const target = state.users.find((u) => u.id === userId);
      if (!target) {
        return c.json({ error: 'User not found' }, 404);
      }

      const assignedRole = parsed.data.role ?? target.role;
      const nextUsers = state.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              status: 'ACTIVE' as const,
              role: assignedRole,
              facilityId:
                parsed.data.facilityId !== undefined
                  ? parsed.data.facilityId || undefined
                  : u.facilityId,
            }
          : u,
      );
      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'USER_UPDATED',
        userId,
        `Approved operator ${target.email} as ${assignedRole}`,
      );
      await store.setState({
        ...state,
        users: nextUsers,
        auditLog: nextAudit,
      });

      const updated = await store.getState();
      return c.json({
        users: updated.users.map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role,
          facilityId: u.facilityId ?? null,
          status: u.status ?? 'ACTIVE',
        })),
      });
    },
  );

  app.post(
    '/api/users/:id/reject',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const userId = c.req.param('id');
      const actor = c.get('user');
      const state = await store.getState();
      const target = state.users.find((u) => u.id === userId);
      if (!target) {
        return c.json({ error: 'User not found' }, 404);
      }
      if (target.status !== 'PENDING') {
        return c.json({ error: 'Only pending registrations can be rejected here' }, 400);
      }

      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'USER_UPDATED',
        userId,
        `Rejected pending registration for ${target.email}`,
      );
      await store.setState({
        ...state,
        users: state.users.filter((u) => u.id !== userId),
        auditLog: nextAudit,
      });

      return c.json({ rejected: true });
    },
  );

  app.post('/api/users', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const parsed = upsertUserSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid user payload' }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const emailLower = parsed.data.email.toLowerCase();
    const existing = state.users.find((u) => u.email.toLowerCase() === emailLower);

    let nextUsers: StoredUser[];
    let targetId: string;
    if (existing) {
      targetId = existing.id;
      nextUsers = state.users.map((u) =>
        u.id === existing.id
          ? {
              ...u,
              name: parsed.data.name,
              role: parsed.data.role,
              status: 'ACTIVE',
              facilityId: parsed.data.facilityId || undefined,
              ...(parsed.data.password ? { passwordHash: hashPassword(parsed.data.password) } : {}),
            }
          : u,
      );
    } else {
      targetId = `user-${crypto.randomUUID().slice(0, 8)}`;
      const newUser: StoredUser = {
        id: targetId,
        email: emailLower,
        name: parsed.data.name,
        role: parsed.data.role,
        passwordHash: hashPassword(parsed.data.password ?? crypto.randomUUID()),
        ...(parsed.data.facilityId ? { facilityId: parsed.data.facilityId } : {}),
        status: 'ACTIVE',
      };
      nextUsers = [...state.users, newUser];
    }

    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      actor,
      'USER_UPDATED',
      targetId,
      `${existing ? 'Updated' : 'Invited'} ${parsed.data.role} ${emailLower}${parsed.data.facilityId ? ` (facility ${parsed.data.facilityId})` : ''}`,
    );

    await store.setState({
      ...state,
      users: nextUsers,
      auditLog: nextAudit,
    });

    const updated = await store.getState();
    return c.json({
      users: updated.users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        facilityId: u.facilityId ?? null,
        status: u.status ?? 'ACTIVE',
      })),
    });
  });

  app.delete('/api/users/:id', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const userId = c.req.param('id');
    const actor = c.get('user');
    if (actor.id === userId) {
      return c.json({ error: 'Cannot delete the currently signed-in user' }, 400);
    }

    const state = await store.getState();
    const target = state.users.find((u) => u.id === userId);
    if (!target) {
      return c.json({ error: 'User not found' }, 404);
    }

    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      actor,
      'USER_UPDATED',
      userId,
      `Removed operator ${target.email} (${target.role})`,
    );

    await store.setState({
      ...state,
      users: state.users.filter((u) => u.id !== userId),
      auditLog: nextAudit,
    });

    return c.json({ removed: true });
  });

  app.post('/api/ai/copilot', requireAuth(env), async (c) => {
    const parsed = z
      .object({
        question: z.string().min(2).max(500),
        requireConfirmation: z.boolean().optional().default(false),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Question must be 2–500 characters' }, 400);
    }
    const state = await store.getState();
    const actor = c.get('user');
    const snapshot = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const result = await aiRouter.askSupplyCopilot(parsed.data.question, snapshot, state.dataset);
    if (
      parsed.data.requireConfirmation &&
      result.command &&
      result.command.type !== 'NONE'
    ) {
      const preview = describeCopilotCommand(result.command, snapshot) ?? 'Confirm voice action';
      return c.json({
        ...result,
        actionStatus: 'PENDING_CONFIRMATION',
        actionTaken: preview,
        pendingCommand: result.command,
      });
    }
    const execResult = await executeCopilotCommand(result.command, store, actor, snapshot);
    return c.json({
      ...result,
      actionStatus: execResult.actionStatus,
      actionTaken: execResult.actionTaken,
      dashboard: execResult.dashboard,
    });
  });

  app.post('/api/ai/copilot/confirm', requireAuth(env), async (c) => {
    const parsed = z
      .object({ command: copilotCommandSchema })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid pending command payload' }, 400);
    }
    const state = await store.getState();
    const actor = c.get('user');
    const snapshot = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const execResult = await executeCopilotCommand(parsed.data.command, store, actor, snapshot);
    return c.json(execResult);
  });

  app.post('/api/ai/transcribe', requireAuth(env), async (c) => {
    if (!aiRouter.isConfigured) {
      return c.json({ error: 'Cloud STT not configured', fallback: 'WEB_SPEECH_API' }, 503);
    }
    const body = await c.req.parseBody().catch(() => null);
    const audio = body?.audio;
    if (!(audio instanceof File)) {
      return c.json({ error: 'Missing audio file field' }, 400);
    }
    if (audio.size > 10 * 1024 * 1024) {
      return c.json({ error: 'Audio file exceeds 10 MB limit' }, 400);
    }
    try {
      const result = await aiRouter.transcribeAudio(audio);
      return c.json(result);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Transcription failed', fallback: 'WEB_SPEECH_API' },
        502,
      );
    }
  });

  app.post('/api/ai/speak', requireAuth(env), async (c) => {
    if (!aiRouter.isConfigured) {
      return c.json({ error: 'Cloud TTS not configured', fallback: 'SPEECH_SYNTHESIS' }, 503);
    }
    const parsed = z
      .object({ text: z.string().min(1).max(1000) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'text must be 1–1000 characters' }, 400);
    }
    try {
      const result = await aiRouter.synthesizeSpeech(parsed.data.text);
      return new Response(result.audioBuffer, {
        status: 200,
        headers: {
          'Content-Type': result.contentType,
          'X-LLM-Model': result.modelUsed,
        },
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'TTS failed', fallback: 'SPEECH_SYNTHESIS' },
        502,
      );
    }
  });

  app.post('/api/ai/enrich', requireAuth(env), async (c) => {
    const state = await store.getState();
    const snapshot = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const result = await aiRouter.enrichIntelligenceWithAi(snapshot);
    return c.json(result);
  });

  app.post(
    '/api/ai/memo',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const parsed = z
        .object({ proposalId: z.string().optional() })
        .safeParse(await c.req.json().catch(() => ({})));
      const state = await store.getState();
      const snapshot = analyzeCoreIntelligence(
        state.dataset,
        state.inTransit,
        state.rejectedPairs,
        state.scheduledOrders,
      );
      const memo = await aiRouter.draftExecutiveMemo(
        snapshot,
        parsed.success ? parsed.data.proposalId : undefined,
      );
      return c.json(memo);
    },
  );

  return app;
}
