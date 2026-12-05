import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { parseEnv } from '../server/env.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

afterEach(() => {
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Slice 08: Intelligent Procurement Planning & Redistribution Netting', () => {
  it('nets out pending transfers and raises PO quantities when a transfer is rejected', () => {
    const dataset = createClassicPreset();
    const withTransfers = analyzeCoreIntelligence(dataset);
    const propBA = withTransfers.proposals.find(
      (p) => p.fromFacilityId === 'fac-b' && p.toFacilityId === 'fac-a' && p.medicineId === 'med-x',
    )!;
    expect(propBA).toBeDefined();

    // Reject B -> A Medicine X: Facility A now needs a much larger PO
    const withoutTransfer = analyzeCoreIntelligence(dataset, [], ['fac-b::fac-a::med-x']);
    const poWithout = withoutTransfer.procurement.find(
      (p) => p.facilityId === 'fac-a' && p.medicineId === 'med-x',
    );
    expect(poWithout).toBeDefined();
    expect(poWithout?.urgency).toBe('EXPEDITE');
    expect(poWithout?.recommendedOrderQty).toBeGreaterThanOrEqual(20);
  });

  it('approves PO into scheduledOrders and records PO_APPROVED audit entry', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s08-'));
    tempDirs.push(dir);
    const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'medpulse.db') });
    const store = initStore(env);
    openStores.push(store);
    const app = createApp(env, store);

    const loginRes = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'OFFICER' }),
    });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0]!;

    const dash = (await (
      await app.request('/api/dashboard', { headers: { Cookie: cookie } })
    ).json()) as {
      intelligence: { proposals: Array<{ id: string }> };
    };
    const propId = dash.intelligence.proposals[0]!.id;

    // Rejecting a transfer triggers a procurement recommendation
    const rejectRes = await app.request(`/api/transfers/${propId}/decide`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'REJECT', note: 'Route unavailable' }),
    });
    const afterReject = (await rejectRes.json()) as {
      intelligence: { procurement: Array<{ id: string }> };
    };
    const recId = afterReject.intelligence.procurement[0]!.id;

    const poRes = await app.request(`/api/procurement/${recId}/approve`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(poRes.status).toBe(200);
    const updated = (await poRes.json()) as {
      scheduledOrders: Array<{ id: string }>;
      auditLog: Array<{ action: string }>;
    };
    expect(updated.scheduledOrders).toHaveLength(1);
    expect(updated.auditLog[0]?.action).toBe('PO_APPROVED');
  });
});
