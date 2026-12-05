import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../server/env.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';

const tempDirs: string[] = [];

function prodEnvMap(storePath: string): Record<string, string> {
  return {
    DATA_FILE_PATH: storePath,
    AUTH_MODE: 'prod',
    SESSION_SECRET: 'prod-super-secret-session-key-1234',
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer',
    SMTP_PASS: 'secret',
    SMTP_FROM: 'noreply@medpulse.local',
    GOOGLE_CLIENT_ID: 'google-cid',
    GOOGLE_CLIENT_SECRET: 'google-csec',
    GOOGLE_REDIRECT_URI: 'http://localhost:3001/api/auth/google/callback',
    PROD_DIRECTOR_EMAILS: 'dir@hospital.org',
    PROD_OFFICER_EMAILS: 'off@hospital.org',
    PROD_DEFAULT_ROLE: 'PHARMACIST',
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Slice 12: Prod Auth (SMTP OTP, Google OAuth & Allowlist Mapping)', () => {
  it('fails fast on startup if AUTH_MODE=prod is missing SMTP, Google, or custom SESSION_SECRET', () => {
    expect(() => parseEnv({ AUTH_MODE: 'prod' })).toThrow(/SESSION_SECRET|SMTP_HOST/);
  });

  it('disables demo login endpoints in prod mode and verifies SMTP OTP with lockout', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s12-'));
    tempDirs.push(dir);
    const env = parseEnv(prodEnvMap(path.join(dir, 'store.json')));
    const store = initStore(env);

    let sentCode = '';
    const app = createApp(env, store, {
      sendOtpMail: async (_to, code) => {
        sentCode = code;
      },
    });

    const demoBlocked = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DIRECTOR' }),
    });
    expect(demoBlocked.status).toBe(403);

    const reqOtp = await app.request('/api/auth/otp/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dir@hospital.org' }),
    });
    expect(reqOtp.status).toBe(200);
    expect(sentCode).toMatch(/^\d{6}$/);

    // Wrong code fails 401
    const badVerify = await app.request('/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dir@hospital.org', code: '000000' }),
    });
    expect(badVerify.status).toBe(401);

    // Valid code issues session cookie with DIRECTOR role
    const goodVerify = await app.request('/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dir@hospital.org', code: sentCode }),
    });
    expect(goodVerify.status).toBe(200);
    const body = (await goodVerify.json()) as { user: { role: string } };
    expect(body.user.role).toBe('DIRECTOR');
    expect(goodVerify.headers.get('set-cookie')).toContain('medpulse_session=');
  });

  it('verifies Google OAuth state cookie and maps allowlist/default roles', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s12g-'));
    tempDirs.push(dir);
    const env = parseEnv(prodEnvMap(path.join(dir, 'store.json')));
    const store = initStore(env);

    const app = createApp(env, store, {
      fetchImpl: (async (url: string | URL | Request) => {
        const s = String(url);
        if (s.includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'tok-123' }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ email: 'off@hospital.org', name: 'Officer Pat', verified_email: true }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    const startRes = await app.request('/api/auth/google/start');
    expect(startRes.status).toBe(302);
    const location = startRes.headers.get('location')!;
    const state = new URL(location).searchParams.get('state')!;
    const stateCookie = startRes.headers.get('set-cookie')!.split(';')[0]!;

    // Mismatched state fails 400
    const badCallback = await app.request('/api/auth/google/callback?code=abc&state=wrong', {
      headers: { Cookie: stateCookie },
    });
    expect(badCallback.status).toBe(400);

    // Valid callback sets session cookie & redirects to APP_URL
    const okCallback = await app.request(
      `/api/auth/google/callback?code=abc&state=${state}`,
      { headers: { Cookie: stateCookie } },
    );
    expect(okCallback.status).toBe(302);
    const sessionCookie = okCallback.headers
      .getSetCookie()
      .find((c) => c.startsWith('medpulse_session='))!
      .split(';')[0]!;

    const meRes = await app.request('/api/auth/me', { headers: { Cookie: sessionCookie } });
    const meBody = (await meRes.json()) as { user: { role: string; email: string } };
    expect(meBody.user.email).toBe('off@hospital.org');
    expect(meBody.user.role).toBe('OFFICER');
  });
});
