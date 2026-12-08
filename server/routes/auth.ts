import crypto from 'node:crypto';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { appendAuditEntry } from '../audit.js';
import type { AiRouterService } from '../ai.js';
import {
  clearSessionCookie,
  getAuthenticatedUser,
  hashPassword,
  setSessionCookie,
  verifyPassword,
  type SessionUser,
  type StoredUser,
} from '../auth.js';
import type { AppEnv } from '../env.js';
import { createRateLimiter } from '../middleware.js';
import {
  OtpManager,
  buildGoogleAuthUrl,
  createDefaultMailer,
  exchangeGoogleCode,
  resolveProdRole,
  type ProdAuthDeps,
} from '../prodAuth.js';
import type { Store } from '../storeSchema.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const demoQuickLoginSchema = z.object({
  role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
});

const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80),
  password: z.string().min(6).optional(),
  facilityId: z.string().optional(),
});

function isBootstrapAdmin(email: string, env: AppEnv): boolean {
  const norm = email.trim().toLowerCase();
  return env.PROD_DIRECTOR_EMAILS.split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(norm);
}

async function resolveOrGateUser(
  store: Store,
  env: AppEnv,
  identity: { email: string; name: string },
): Promise<{ allowed: boolean; sessionUser?: SessionUser }> {
  const emailLower = identity.email.trim().toLowerCase();
  const state = await store.getState();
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

  const bootstrapRole = resolveProdRole(emailLower, env);
  const explicitBootstrap =
    isBootstrapAdmin(emailLower, env) || bootstrapRole !== env.PROD_DEFAULT_ROLE;

  if (explicitBootstrap || state.users.length === 0) {
    const assignedRole = explicitBootstrap ? bootstrapRole : 'DIRECTOR';
    const newUser: StoredUser = {
      id: `usr-${crypto.createHash('sha256').update(emailLower).digest('hex').slice(0, 10)}`,
      email: emailLower,
      name: identity.name.trim() || emailLower.split('@')[0] || emailLower,
      role: assignedRole,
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
    name: identity.name.trim() || emailLower.split('@')[0] || emailLower,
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
    `New operator registration pending approval: ${emailLower}`,
  );
  await store.setState({
    ...state,
    users: [...state.users, pendingUser],
    auditLog: nextAudit,
  });
  return { allowed: false };
}

export function registerAuthRoutes(
  app: Hono,
  env: AppEnv,
  store: Store,
  aiRouter: AiRouterService,
  prodDeps: ProdAuthDeps,
): void {
  const authLimiter = createRateLimiter(30, 60_000);
  const otpManager =
    env.AUTH_MODE === 'prod'
      ? new OtpManager(env, prodDeps.sendOtpMail ?? createDefaultMailer(env), store)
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
      liveVoiceConfigured: Boolean(env.AI_ENABLED && env.GEMINI_API_KEY.trim()),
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

  app.post('/api/auth/login', authLimiter, async (c) => {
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

  app.post('/api/auth/otp/request', authLimiter, async (c) => {
    if (env.AUTH_MODE !== 'prod' || !otpManager) {
      return c.json({ error: 'OTP auth is only enabled in prod mode' }, 403);
    }
    const parsed = z.object({ email: z.string().email() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Valid email is required' }, 400);
    }
    const otpRes = await otpManager.requestOtp(parsed.data.email);
    if (!otpRes.ok) {
      return c.json({ error: otpRes.error }, otpRes.status);
    }
    return c.json({ ok: true, ttlSeconds: env.OTP_TTL_SECONDS });
  });

  app.post('/api/auth/otp/verify', authLimiter, async (c) => {
    if (env.AUTH_MODE !== 'prod' || !otpManager) {
      return c.json({ error: 'OTP auth is only enabled in prod mode' }, 403);
    }
    const parsed = z
      .object({ email: z.string().email(), code: z.string().min(4).max(12) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Email and verification code are required' }, 400);
    }
    const result = await otpManager.verifyOtp(parsed.data.email, parsed.data.code);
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

  app.post('/api/auth/register', authLimiter, async (c) => {
    const parsed = registerSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Valid email and name are required' }, 400);
    }
    const state = await store.getState();
    const emailLower = parsed.data.email.trim().toLowerCase();
    const existing = state.users.find((u) => u.email.toLowerCase() === emailLower);
    if (existing) {
      return c.json(
        {
          status: 'PENDING_APPROVAL',
          message: 'Registration submitted. Please wait for a Director or Officer to approve your account.',
        },
        202,
      );
    }

    const pendingUser: StoredUser = {
      id: `user-${crypto.randomUUID().slice(0, 8)}`,
      email: emailLower,
      name: parsed.data.name.trim(),
      role: env.PROD_DEFAULT_ROLE,
      passwordHash: hashPassword(parsed.data.password ?? crypto.randomUUID()),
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
      secure: env.APP_URL.startsWith('https://'),
    });
    return c.redirect(buildGoogleAuthUrl(env, state));
  });

  app.get('/api/auth/google/callback', async (c) => {
    if (env.AUTH_MODE !== 'prod') {
      return c.json({ error: 'Google OAuth is only enabled in prod mode' }, 403);
    }
    const code = c.req.query('code');
    const state = c.req.query('state');
    const expectedState = getCookie(c, 'medpulse_oauth_state');
    deleteCookie(c, 'medpulse_oauth_state', { path: '/' });

    if (!code || !state || !expectedState || state !== expectedState) {
      return c.json({ error: 'Invalid OAuth state or authorization code' }, 400);
    }

    try {
      const profile = await exchangeGoogleCode(env, code, prodDeps.fetchImpl);
      const gate = await resolveOrGateUser(store, env, {
        email: profile.email,
        name: profile.name,
      });
      if (!gate.allowed || !gate.sessionUser) {
        return c.redirect('/?pending=1');
      }
      setSessionCookie(c, gate.sessionUser, env);
      return c.redirect('/');
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Google OAuth exchange failed' },
        401,
      );
    }
  });
}
