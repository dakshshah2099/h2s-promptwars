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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s06-'));
  tempDirs.push(dir);
  const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'medpulse.db') });
  const store = initStore(env);
  openStores.push(store);
  return createApp(env, store);
}

async function loginAs(app: ReturnType<typeof createApp>, role: 'DIRECTOR' | 'OFFICER' | 'PHARMACIST') {
  const res = await app.request('/api/auth/demo-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  return res.headers.get('set-cookie')!.split(';')[0]!;
}

afterEach(() => {
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Slice 06: Transfer Approval Workflow, In-Transit & Shared Audit', () => {
  it('approving deducts donor batch into In-Transit Shipment and logs audit entry', async () => {
    const app = setupApp();
    const cookie = await loginAs(app, 'OFFICER');

    const dash = (await (
      await app.request('/api/dashboard', { headers: { Cookie: cookie } })
    ).json()) as {
      intelligence: { proposals: Array<{ id: string; batchId: string; quantity: number }> };
    };
    const prop = dash.intelligence.proposals.find((p) => p.batchId === 'B-X-01')!;

    const approveRes = await app.request(`/api/transfers/${prop.id}/decide`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE' }),
    });
    expect(approveRes.status).toBe(200);
    const updated = (await approveRes.json()) as {
      inTransit: Array<{ quantity: number; batchId: string }>;
      auditLog: Array<{ action: string; actorRole: string }>;
    };
    expect(updated.inTransit).toHaveLength(1);
    expect(updated.inTransit[0]?.quantity).toBe(prop.quantity);
    expect(updated.auditLog[0]?.action).toBe('TRANSFER_APPROVED');
    expect(updated.auditLog[0]?.actorRole).toBe('OFFICER');
  });

  it('rejects oversized modify quantity violating donor safety or capacity and blocks PHARMACIST', async () => {
    const app = setupApp();
    const pharmCookie = await loginAs(app, 'PHARMACIST');
    const dirCookie = await loginAs(app, 'DIRECTOR');

    const dash = (await (
      await app.request('/api/dashboard', { headers: { Cookie: dirCookie } })
    ).json()) as {
      intelligence: { proposals: Array<{ id: string; batchId: string }> };
    };
    const prop = dash.intelligence.proposals[0]!;

    const pharmRes = await app.request(`/api/transfers/${prop.id}/decide`, {
      method: 'POST',
      headers: { Cookie: pharmCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE' }),
    });
    expect(pharmRes.status).toBe(403);

    const invalidModify = await app.request(`/api/transfers/${prop.id}/decide`, {
      method: 'POST',
      headers: { Cookie: dirCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'MODIFY', quantity: 9999 }),
    });
    expect(invalidModify.status).toBe(400);
  });
});
