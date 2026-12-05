import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../server/env.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

function setupTestApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s02-'));
  tempDirs.push(dir);
  const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'medpulse.db') });
  const store = initStore(env);
  openStores.push(store);
  return createApp(env, store);
}

afterEach(() => {
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Slice 02: Demo Auth, Sessions & RBAC', () => {
  it('returns 401 when unauthenticated and rejects invalid passwords', async () => {
    const app = setupTestApp();
    const meRes = await app.request('/api/auth/me');
    expect(meRes.status).toBe(401);

    const badLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'director@medpulse.local', password: 'wrong' }),
    });
    expect(badLogin.status).toBe(401);
  });

  it('issues signed session cookie on password login and clears it on logout', async () => {
    const app = setupTestApp();
    const loginRes = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'director@medpulse.local', password: 'director123' }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get('set-cookie');
    expect(cookie).toContain('medpulse_session=');

    const meRes = await app.request('/api/auth/me', {
      headers: { Cookie: cookie!.split(';')[0]! },
    });
    expect(meRes.status).toBe(200);
    const body = (await meRes.json()) as { user: { role: string } };
    expect(body.user.role).toBe('DIRECTOR');

    const logoutRes = await app.request('/api/auth/logout', { method: 'POST' });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('enforces RBAC: PHARMACIST receives 403 on operational mutations while OFFICER/DIRECTOR succeed', async () => {
    const app = setupTestApp();

    const pharmRes = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'PHARMACIST' }),
    });
    const pharmCookie = pharmRes.headers.get('set-cookie')!.split(';')[0]!;
    const denied = await app.request('/api/operations/authorize-check', {
      method: 'POST',
      headers: { Cookie: pharmCookie },
    });
    expect(denied.status).toBe(403);

    const officerRes = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'OFFICER' }),
    });
    const officerCookie = officerRes.headers.get('set-cookie')!.split(';')[0]!;
    const allowed = await app.request('/api/operations/authorize-check', {
      method: 'POST',
      headers: { Cookie: officerCookie },
    });
    expect(allowed.status).toBe(200);
  });
});
