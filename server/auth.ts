import crypto from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import type { OperatorRole } from '../src/engine/types.js';
import type { AppEnv } from './env.js';
import type { Store } from './storeSchema.js';

export const SESSION_COOKIE_NAME = 'medpulse_session';

export type UserStatus = 'ACTIVE' | 'PENDING';

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  role: OperatorRole;
  passwordHash: string;
  facilityId?: string;
  status?: UserStatus;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: OperatorRole;
  facilityId?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function createSeededDemoUsers(): StoredUser[] {
  return [
    {
      id: 'usr-director',
      email: 'director@medpulse.local',
      name: 'Dr. Elena Vance',
      role: 'DIRECTOR',
      passwordHash: hashPassword('director123'),
    },
    {
      id: 'usr-officer',
      email: 'officer@medpulse.local',
      name: 'Marcus Chen',
      role: 'OFFICER',
      passwordHash: hashPassword('officer123'),
    },
    {
      id: 'usr-pharmacist',
      email: 'pharmacist@medpulse.local',
      name: 'Priya Nair',
      role: 'PHARMACIST',
      facilityId: 'fac-a',
      passwordHash: hashPassword('pharmacist123'),
    },
  ];
}

const tokenPayloadSchema = z.object({
  user: z.object({
    id: z.string().min(1),
    email: z.string().min(1),
    name: z.string().min(1),
    role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    facilityId: z.string().optional(),
  }),
  exp: z.number().finite(),
});

interface TokenPayload {
  user: SessionUser;
  exp: number;
}

export function signSessionToken(user: SessionUser, secret: string, ttlSeconds = 86_400): string {
  const payload: TokenPayload = {
    user,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): SessionUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const raw = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as unknown;
    const parsed = tokenPayloadSchema.safeParse(raw);
    if (!parsed.success || parsed.data.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed.data.user;
  } catch {
    return null;
  }
}

export function setSessionCookie(c: Context, user: SessionUser, env: AppEnv): void {
  const token = signSessionToken(user, env.SESSION_SECRET);
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 86_400,
    secure: env.APP_URL.startsWith('https://'),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}

export function getAuthenticatedUser(c: Context, env: AppEnv): SessionUser | null {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) return null;
  return verifySessionToken(token, env.SESSION_SECRET);
}

export function requireAuth(
  env: AppEnv,
  store?: Store,
): MiddlewareHandler<{ Variables: { user: SessionUser } }> {
  return async (c, next) => {
    const user = getAuthenticatedUser(c, env);
    if (!user) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    if (store) {
      const state = await store.getState();
      const record = state.users.find(
        (u) => u.id === user.id || u.email.toLowerCase() === user.email.toLowerCase(),
      );
      if (env.AUTH_MODE === 'demo' && !record) {
        return c.json({ error: 'Session revoked' }, 401);
      }
      if (
        record &&
        ((record.status ?? 'ACTIVE') !== 'ACTIVE' ||
          record.role !== user.role ||
          (record.facilityId ?? undefined) !== (user.facilityId ?? undefined))
      ) {
        return c.json({ error: 'Session no longer valid' }, 401);
      }
    }
    c.set('user', user);
    await next();
  };
}

export function requireRole(
  allowed: OperatorRole[],
): MiddlewareHandler<{ Variables: { user: SessionUser } }> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user || !allowed.includes(user.role)) {
      return c.json(
        { error: `Insufficient permissions: requires ${allowed.join(' or ')}` },
        403,
      );
    }
    await next();
  };
}
