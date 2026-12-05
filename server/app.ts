import { Hono } from 'hono';
import { z } from 'zod';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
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

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const demoQuickLoginSchema = z.object({
  role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
});

export function createApp(env: AppEnv, store: Store): Hono {
  const app = new Hono();

  app.get('/api/health', (c) => {
    const state = store.getState();
    return c.json({
      status: 'ok',
      schemaVersion: state.schemaVersion,
      authMode: env.AUTH_MODE,
      defaultScenario: env.DEFAULT_SCENARIO,
      scenarioId: state.scenarioId,
      currentSimDay: state.currentSimDay,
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

  app.get('/api/dashboard', requireAuth(env), (c) => {
    const state = store.getState();
    const intelligence = analyzeCoreIntelligence(state.dataset);
    return c.json({
      scenarioId: state.scenarioId,
      currentSimDay: state.currentSimDay,
      dataset: state.dataset,
      intelligence,
    });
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

  return app;
}
