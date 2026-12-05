import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../server/env.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

function setupApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s04-'));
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

describe('Slice 04: Authenticated Dashboard API', () => {
  it('requires auth for /api/dashboard and returns 3-facility classic demo intelligence', async () => {
    const app = setupApp();

    const unauth = await app.request('/api/dashboard');
    expect(unauth.status).toBe(401);

    const loginRes = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'PHARMACIST' }),
    });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0]!;

    const dashRes = await app.request('/api/dashboard', {
      headers: { Cookie: cookie },
    });
    expect(dashRes.status).toBe(200);
    const body = (await dashRes.json()) as {
      scenarioId: string;
      intelligence: { kpis: { criticalStockouts: number; atRiskUnitsTotal: number } };
    };
    expect(body.scenarioId).toBe('classic-3-facility');
    expect(body.intelligence.kpis.criticalStockouts).toBeGreaterThanOrEqual(2);
    expect(body.intelligence.kpis.atRiskUnitsTotal).toBeGreaterThan(0);
  });
});
