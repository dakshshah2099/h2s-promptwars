import crypto from 'node:crypto';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { validateTransferQuantity } from '../src/engine/redistribution.js';
import { advanceSimulationDays } from '../src/engine/simulator.js';
import { applyShockEvent } from '../src/engine/shocks.js';
import { exportDatasetCsv, parseAndApplyImport } from '../src/engine/importExport.js';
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
  requireAuth,
  requireRole,
  setSessionCookie,
  verifyPassword,
  type SessionUser,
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
]);

const importSchema = z.object({
  format: z.enum(['csv', 'json']),
  mode: z.enum(['replace', 'upsert']).default('replace'),
  content: z.string().min(1),
});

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

  app.get('/api/health', (c) => {
    const state = store.getState();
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

    const userRecord = store
      .getState()
      .users.find((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
    if (!userRecord || !verifyPassword(parsed.data.password, userRecord.passwordHash)) {
      return c.json({ error: 'Invalid email or password' }, 401);
    }

    const sessionUser: SessionUser = {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role,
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

    const userRecord = store.getState().users.find((u) => u.role === parsed.data.role);
    if (!userRecord) {
      return c.json({ error: 'Demo user not seeded' }, 404);
    }

    const sessionUser: SessionUser = {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role,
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
    setSessionCookie(c, result.user, env);
    return c.json({ user: result.user });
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
    const sessionUser: SessionUser = {
      id: `usr-${crypto.createHash('sha256').update(profile.email).digest('hex').slice(0, 10)}`,
      email: profile.email,
      name: profile.name,
      role: resolveProdRole(profile.email, env),
    };
    setSessionCookie(c, sessionUser, env);
    return c.redirect(env.APP_URL);
  });

  app.get('/api/dashboard', requireAuth(env), (c) => {
    const state = store.getState();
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

      const state = store.getState();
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
        store.setState({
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

        store.setState({
          ...state,
          dataset: { ...state.dataset, batches: updatedBatches },
          inTransit: [...state.inTransit, shipment],
          auditLog: nextAudit,
        });
      }

      const updated = store.getState();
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

      const state = store.getState();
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

      store.setState({
        ...state,
        currentSimDay: result.dataset.currentSimDay,
        dataset: result.dataset,
        inTransit: result.inTransit,
        scheduledOrders: result.scheduledOrders,
        rejectedPairs: [],
        auditLog: nextAudit,
      });

      const updated = store.getState();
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

  app.post('/api/scenario/reset', requireAuth(env), requireRole(['DIRECTOR']), (c) => {
    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

  app.get('/api/export', requireAuth(env), (c) => {
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = store.getState();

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

    const state = store.getState();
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

    store.setState({
      ...state,
      scenarioId: parsed.data.scenarioId,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

  app.get('/api/export', requireAuth(env), (c) => {
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = store.getState();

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

  app.post('/api/simulate/shock', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const parsed = shockSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid shock payload' }, 400);
    }

    const state = store.getState();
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

    store.setState({
      ...state,
      dataset: result.dataset,
      inTransit: result.inTransit,
      scheduledOrders: result.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

  app.get('/api/export', requireAuth(env), (c) => {
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = store.getState();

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

  app.post(
    '/api/procurement/:id/approve',
    requireAuth(env),
    requireRole(['DIRECTOR', 'OFFICER']),
    (c) => {
      const recId = c.req.param('id');
      const state = store.getState();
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

      store.setState({
        ...state,
        scheduledOrders: [...state.scheduledOrders, po],
        auditLog: nextAudit,
      });

      const updated = store.getState();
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

      const state = store.getState();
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

      store.setState({
        ...state,
        currentSimDay: result.dataset.currentSimDay,
        dataset: result.dataset,
        inTransit: result.inTransit,
        scheduledOrders: result.scheduledOrders,
        rejectedPairs: [],
        auditLog: nextAudit,
      });

      const updated = store.getState();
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

  app.post('/api/scenario/reset', requireAuth(env), requireRole(['DIRECTOR']), (c) => {
    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

  app.get('/api/export', requireAuth(env), (c) => {
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = store.getState();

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

    const state = store.getState();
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

    store.setState({
      ...state,
      scenarioId: parsed.data.scenarioId,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

  app.get('/api/export', requireAuth(env), (c) => {
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = store.getState();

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

  app.post('/api/simulate/shock', requireAuth(env), requireRole(['DIRECTOR']), async (c) => {
    const parsed = shockSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid shock payload' }, 400);
    }

    const state = store.getState();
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

    store.setState({
      ...state,
      dataset: result.dataset,
      inTransit: result.inTransit,
      scheduledOrders: result.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

    const state = store.getState();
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

    store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    });

    const updated = store.getState();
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

  app.get('/api/export', requireAuth(env), (c) => {
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = store.getState();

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
    const state = store.getState();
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
    const execResult = executeCopilotCommand(result.command, store, actor, snapshot);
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
    const state = store.getState();
    const actor = c.get('user');
    const snapshot = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const execResult = executeCopilotCommand(parsed.data.command, store, actor, snapshot);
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
    const state = store.getState();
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
      const state = store.getState();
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
