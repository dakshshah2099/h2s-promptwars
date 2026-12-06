import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../server/env.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { formatSimDate } from '../src/engine/dates.js';
import { recordDispensing, receiveBatch, confirmTransferReceipt } from '../src/engine/operations.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

function setupApp(extraEnv: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-ops-'));
  tempDirs.push(dir);
  const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'medpulse.db'), ...extraEnv });
  const store = initStore(env);
  openStores.push(store);
  const webhookMock = vi.fn<typeof fetch>(async () => new Response('ok', { status: 200 }));
  const app = createApp(env, store, { aiFetchImpl: webhookMock });
  return { app, store, webhookMock };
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

describe('Live Operations: Dispensing, Receiving, ERP Sync & Facility RBAC', () => {
  it('formats sim dates as Day N in demo and calendar dates in prod', () => {
    expect(formatSimDate(3, '2026-12-06', 'demo')).toBe('Day 3');
    expect(formatSimDate(3, '2026-12-06', 'prod')).toBe('Dec 9, 2026');
  });

  it('records FEFO dispensing and accumulates same-day dispenses into one dailyHistory bucket', () => {
    const ds = createClassicPreset();
    const beforeLen = ds.consumption.find((c) => c.facilityId === 'fac-b' && c.medicineId === 'med-x')!.dailyHistory.length;

    const first = recordDispensing(ds, { facilityId: 'fac-b', medicineId: 'med-x', quantity: 5 });
    expect(first.dispensedUnits).toBe(5);
    expect(first.dataset.batches.find((b) => b.id === 'B-X-01')!.quantity).toBe(55);

    const second = recordDispensing(first.dataset, { facilityId: 'fac-b', medicineId: 'med-x', quantity: 3 });
    expect(second.dispensedUnits).toBe(3);
    expect(second.dataset.batches.find((b) => b.id === 'B-X-01')!.quantity).toBe(52);

    const rec = second.dataset.consumption.find((c) => c.facilityId === 'fac-b' && c.medicineId === 'med-x')!;
    expect(rec.dailyHistory.length).toBe(beforeLen + 1);
    expect(rec.dailyHistory[rec.dailyHistory.length - 1]).toBe(8);
  });

  it('supports partial transfer receipt and logs transit loss', () => {
    const ds = createClassicPreset();
    const res = confirmTransferReceipt(
      ds,
      [
        {
          id: 'ship-1',
          proposalId: 'prop-1',
          fromFacilityId: 'fac-b',
          fromFacilityName: 'Facility B',
          toFacilityId: 'fac-a',
          toFacilityName: 'Facility A',
          medicineId: 'med-x',
          medicineName: 'Medicine X',
          batchId: 'B-X-01',
          expiryDay: 18,
          quantity: 20,
          dispatchedDay: 0,
          arrivalDay: 1,
          delayedDays: 0,
        },
      ],
      'ship-1',
      17,
    );
    expect(res.inTransit).toHaveLength(0);
    expect(res.receivedUnits).toBe(17);
    expect(res.transitLossUnits).toBe(3);
    const added = res.dataset.batches.find((b) => b.id === 'B-X-01' && b.facilityId === 'fac-a');
    expect(added?.quantity).toBe(17);
  });

  it('enforces facilityId scoping for PHARMACIST and allows PO/transfer receipt', async () => {
    const { app, store } = setupApp();
    const current = await store.getState();
    await store.setState({
      ...current,
      users: current.users.map((u) =>
        u.role === 'PHARMACIST' ? { ...u, facilityId: 'fac-a' } : u,
      ),
    });

    const pharmCookie = await loginAs(app, 'PHARMACIST');
    const officerCookie = await loginAs(app, 'OFFICER');

    // Pharmacist can dispense at fac-a
    const okDispense = await app.request('/api/operations/dispense', {
      method: 'POST',
      headers: { Cookie: pharmCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ facilityId: 'fac-a', medicineId: 'med-x', quantity: 2 }),
    });
    expect(okDispense.status).toBe(200);

    // Pharmacist is blocked from dispensing at fac-b
    const forbiddenDispense = await app.request('/api/operations/dispense', {
      method: 'POST',
      headers: { Cookie: pharmCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ facilityId: 'fac-b', medicineId: 'med-x', quantity: 2 }),
    });
    expect(forbiddenDispense.status).toBe(403);

    // Officer approves a transfer, then Pharmacist at fac-a confirms partial receipt
    const dash = (await (await app.request('/api/dashboard', { headers: { Cookie: officerCookie } })).json()) as {
      intelligence: { proposals: Array<{ id: string; toFacilityId: string; quantity: number }> };
    };
    const propToA = dash.intelligence.proposals.find((p) => p.toFacilityId === 'fac-a')!;
    const approved = (await (
      await app.request(`/api/transfers/${propToA.id}/decide`, {
        method: 'POST',
        headers: { Cookie: officerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'APPROVE' }),
      })
    ).json()) as { inTransit: Array<{ id: string; quantity: number }> };

    const shipment = approved.inTransit[0]!;
    const rcvRes = await app.request(`/api/transfers/${shipment.id}/receive`, {
      method: 'POST',
      headers: { Cookie: pharmCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ receivedQty: Math.max(1, shipment.quantity - 1) }),
    });
    expect(rcvRes.status).toBe(200);
    const rcvBody = (await rcvRes.json()) as {
      inTransit: unknown[];
      auditLog: Array<{ action: string }>;
    };
    expect(rcvBody.inTransit).toHaveLength(0);
    expect(rcvBody.auditLog[0]?.action).toBe('TRANSFER_RECEIVED');
  });

  it('supports /api/integrations/sync with bearer auth, webhook alerts, and /api/users CRUD', async () => {
    const { app, webhookMock } = setupApp({
      INTEGRATION_API_KEY: 'erp-secret-token',
      ALERT_WEBHOOK_URL: 'https://alerts.example/hook',
    });

    const unauth = await app.request('/api/integrations/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dispensing: [] }),
    });
    expect(unauth.status).toBe(401);

    const syncRes = await app.request('/api/integrations/sync', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer erp-secret-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        dispensing: [{ facilityId: 'fac-a', medicineId: 'med-x', quantity: 1 }],
        batches: [{ facilityId: 'fac-b', medicineId: 'med-y', batchId: 'ERP-01', quantity: 30, expiryDay: 90 }],
      }),
    });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as { syncedDispensedUnits: number; syncedBatches: number };
    expect(syncBody.syncedDispensedUnits).toBe(1);
    expect(syncBody.syncedBatches).toBe(1);
    expect(webhookMock).toHaveBeenCalledTimes(1);

    // User management RBAC: OFFICER can view & approve pending users, PHARMACIST is forbidden
    const pharmCookie = await loginAs(app, 'PHARMACIST');
    const officerCookie = await loginAs(app, 'OFFICER');
    const dirCookie = await loginAs(app, 'DIRECTOR');

    const forbiddenUsers = await app.request('/api/users', { headers: { Cookie: pharmCookie } });
    expect(forbiddenUsers.status).toBe(403);

    // Self-registration creates a PENDING user that cannot log in until approved
    const regRes = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'pending-pharm@medpulse.org',
        name: 'Pending Pharm',
        password: 'password123',
        facilityId: 'fac-a',
      }),
    });
    expect(regRes.status).toBe(202);

    const blockedLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pending-pharm@medpulse.org', password: 'password123' }),
    });
    expect(blockedLogin.status).toBe(403);

    const listAsOfficer = await app.request('/api/users', { headers: { Cookie: officerCookie } });
    expect(listAsOfficer.status).toBe(200);
    const listBody = (await listAsOfficer.json()) as {
      users: Array<{ id: string; email: string; status: string }>;
    };
    const pendingUser = listBody.users.find((u) => u.email === 'pending-pharm@medpulse.org')!;
    expect(pendingUser.status).toBe('PENDING');

    // Officer cannot promote to DIRECTOR, but can approve as PHARMACIST
    const officerPromoteDir = await app.request(`/api/users/${pendingUser.id}/approve`, {
      method: 'POST',
      headers: { Cookie: officerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DIRECTOR' }),
    });
    expect(officerPromoteDir.status).toBe(403);

    const officerApprove = await app.request(`/api/users/${pendingUser.id}/approve`, {
      method: 'POST',
      headers: { Cookie: officerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'PHARMACIST' }),
    });
    expect(officerApprove.status).toBe(200);

    const nowAllowedLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pending-pharm@medpulse.org', password: 'password123' }),
    });
    expect(nowAllowedLogin.status).toBe(200);

    const addUser = await app.request('/api/users', {
      method: 'POST',
      headers: { Cookie: dirCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'clinic-a@medpulse.org',
        name: 'Clinic A Pharm',
        role: 'PHARMACIST',
        facilityId: 'fac-a',
      }),
    });
    expect(addUser.status).toBe(200);
    const usersBody = (await addUser.json()) as {
      users: Array<{ id: string; email: string; facilityId: string | null }>;
    };
    const created = usersBody.users.find((u) => u.email === 'clinic-a@medpulse.org');
    expect(created?.facilityId).toBe('fac-a');

    const delRes = await app.request(`/api/users/${created!.id}`, {
      method: 'DELETE',
      headers: { Cookie: dirCookie },
    });
    expect(delRes.status).toBe(200);
    void receiveBatch;
  });
});
