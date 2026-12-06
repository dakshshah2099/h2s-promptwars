import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../server/env.js';
import { isSafeWebhookUrl } from '../server/middleware.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { exportDatasetCsv } from '../src/engine/importExport.js';
import { createClassicPreset } from '../src/data/classicPreset.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

function setupApp(extraEnv: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-hardening-'));
  tempDirs.push(dir);
  const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'medpulse.db'), ...extraEnv });
  const store = initStore(env);
  openStores.push(store);
  return { env, store, app: createApp(env, store) };
}

afterEach(() => {
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Hardening & Efficiency Regressions', () => {
  it('blocks OFFICER from approving non-pending or DIRECTOR accounts', async () => {
    const { app, store } = setupApp();
    const officerLogin = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'OFFICER' }),
    });
    const officerCookie = officerLogin.headers.get('set-cookie')!.split(';')[0]!;
    const director = store.getState().users.find((u) => u.role === 'DIRECTOR')!;

    const res = await app.request(`/api/users/${director.id}/approve`, {
      method: 'POST',
      headers: { Cookie: officerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'PHARMACIST' }),
    });
    expect(res.status).toBe(400);
    expect(store.getState().users.find((u) => u.id === director.id)?.role).toBe('DIRECTOR');
  });

  it('enforces fail-closed facility scoping for PHARMACIST on dashboard and export', async () => {
    const { app, store } = setupApp();
    const initial = store.getState();
    store.setState({
      ...initial,
      users: initial.users.map((u) =>
        u.role === 'PHARMACIST' ? { ...u, facilityId: undefined } : u,
      ),
    });
    const pharmLogin = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'PHARMACIST' }),
    });
    const unlinkedCookie = pharmLogin.headers.get('set-cookie')!.split(';')[0]!;

    expect((await app.request('/api/dashboard', { headers: { Cookie: unlinkedCookie } })).status).toBe(403);
    expect((await app.request('/api/export', { headers: { Cookie: unlinkedCookie } })).status).toBe(403);

    const curr = store.getState();
    store.setState({
      ...curr,
      users: curr.users.map((u) =>
        u.role === 'PHARMACIST' ? { ...u, facilityId: 'fac-a' } : u,
      ),
    });
    const linkedLogin = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'PHARMACIST' }),
    });
    const linkedCookie = linkedLogin.headers.get('set-cookie')!.split(';')[0]!;
    const dashRes = await app.request('/api/dashboard', { headers: { Cookie: linkedCookie } });
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as { dataset: { facilities: Array<{ id: string }> } };
    expect(dash.dataset.facilities.map((f) => f.id)).toEqual(['fac-a']);
  });

  it('neutralizes CSV formula prefixes in exportDatasetCsv', () => {
    const ds = createClassicPreset();
    ds.facilities[0]!.name = '=CMD("calc")';
    ds.batches[0]!.id = '+SUM(1,2)';
    const csv = exportDatasetCsv(ds);
    expect(csv).not.toContain(',=CMD');
    expect(csv).not.toContain(',+SUM');
    expect(csv).toContain("'=CMD");
    expect(csv).toContain("'+SUM");
  });

  it('returns uniform 202 on self-registration and strips client facilityId', async () => {
    const { app, store } = setupApp();
    const first = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'new-op@medpulse.local',
        name: 'New Op',
        facilityId: 'fac-a',
      }),
    });
    expect(first.status).toBe(202);
    const created = store.getState().users.find((u) => u.email === 'new-op@medpulse.local');
    expect(created?.facilityId).toBeUndefined();

    const duplicate = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'director@medpulse.local', name: 'Dup' }),
    });
    expect(duplicate.status).toBe(202);
  });

  it('persists OTPs in Store across separate createApp instances', async () => {
    const sent: string[] = [];
    const { env, store } = setupApp({
      AUTH_MODE: 'prod',
      SESSION_SECRET: 'test-prod-session-secret-0123456789',
      SMTP_USER: 'mailer@medpulse.local',
      SMTP_PASS: 'smtp-app-password',
      GOOGLE_CLIENT_ID: 'google-client-id',
      GOOGLE_CLIENT_SECRET: 'google-client-secret',
      GOOGLE_REDIRECT_URI: 'http://localhost:3001/api/auth/google/callback',
      PROD_DIRECTOR_EMAILS: 'admin@medpulse.local',
    });
    const sendOtpMail = async (_to: string, code: string) => {
      sent.push(code);
    };

    const app1 = createApp(env, store, { sendOtpMail });
    const reqRes = await app1.request('/api/auth/otp/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@medpulse.local' }),
    });
    expect(reqRes.status).toBe(200);
    expect(sent).toHaveLength(1);

    const app2 = createApp(env, store, { sendOtpMail });
    const verifyRes = await app2.request('/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@medpulse.local', code: sent[0] }),
    });
    expect(verifyRes.status).toBe(200);
  });

  it('rejects tampered confirmToken on /api/ai/copilot/confirm and blocks private webhooks in prod', async () => {
    const { env, app } = setupApp();
    const prodEnv = { ...env, AUTH_MODE: 'prod' as const };
    expect(isSafeWebhookUrl('http://127.0.0.1:8080/hook', prodEnv)).toBe(false);
    expect(isSafeWebhookUrl('https://169.254.169.254/latest', prodEnv)).toBe(false);
    expect(isSafeWebhookUrl('https://alerts.example.com/hook', prodEnv)).toBe(true);

    const login = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DIRECTOR' }),
    });
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const confirmRes = await app.request('/api/ai/copilot/confirm', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        command: { type: 'STEP_SIMULATION', days: 3 },
        confirmToken: 'tampered.token',
      }),
    });
    expect(confirmRes.status).toBe(403);
  });
});
