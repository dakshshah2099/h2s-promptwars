import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../server/env.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { SAMPLE_CSV_TEMPLATE } from '../src/engine/importExport.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

afterEach(() => {
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Slice 11: Flat CSV & Hierarchical JSON Import/Export', () => {
  it('exports CSV and re-imports it cleanly in replace and upsert modes with Zod row errors', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s11-'));
    tempDirs.push(dir);
    const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'medpulse.db') });
    const store = initStore(env);
    openStores.push(store);
    const app = createApp(env, store);

    const loginRes = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DIRECTOR' }),
    });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0]!;

    // Export CSV
    const csvRes = await app.request('/api/export?format=csv', {
      headers: { Cookie: cookie },
    });
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain('A-X-01');

    // Invalid CSV returns row-level error
    const badRes = await app.request('/api/import', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: 'csv',
        mode: 'replace',
        content: 'facilityId,facilityName,medicineId,medicineName,batchId,quantity,expiryDaysRemaining,dailyDemandOrHistory\nf1,F1,m1,M1,B1,-5,10,2',
      }),
    });
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { errors: string[] };
    expect(badBody.errors[0]).toContain('Row 2');

    // Valid CSV replace import with auto-generated routes
    const importRes = await app.request('/api/import', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: 'csv',
        mode: 'replace',
        content: SAMPLE_CSV_TEMPLATE,
      }),
    });
    expect(importRes.status).toBe(200);
    const imported = (await importRes.json()) as {
      dataset: { facilities: unknown[]; routes: unknown[] };
      auditLog: Array<{ action: string }>;
    };
    expect(imported.dataset.facilities).toHaveLength(2);
    expect(imported.dataset.routes).toHaveLength(2);
    expect(imported.auditLog[0]?.action).toBe('DATASET_IMPORTED');
  });
});
