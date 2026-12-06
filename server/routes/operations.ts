import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { analyzeCoreIntelligence } from '../../src/engine/briefings.js';
import {
  confirmTransferReceipt,
  receiveBatch,
  recordDispensing,
} from '../../src/engine/operations.js';
import { validateTransferQuantity } from '../../src/engine/redistribution.js';
import { appendAuditEntry } from '../audit.js';
import { requireRole, type SessionUser } from '../auth.js';
import type { AppEnv } from '../env.js';
import {
  dashboardPayload,
  dispatchCriticalAlerts,
  filterDashboardForActor,
  hasFacilityAccess,
  type AuthMiddleware,
} from '../middleware.js';
import type { ProdAuthDeps } from '../prodAuth.js';
import type { Store } from '../storeSchema.js';

const transferDecisionSchema = z.object({
  action: z.enum(['APPROVE', 'MODIFY', 'REJECT']),
  quantity: z.number().int().positive().optional(),
  note: z.string().max(240).optional(),
});

const dispenseSchema = z.object({
  facilityId: z.string().min(1),
  medicineId: z.string().min(1),
  quantity: z.number().int().positive(),
  batchId: z.string().optional(),
});

const receiveBatchSchema = z.object({
  facilityId: z.string().min(1),
  medicineId: z.string().min(1),
  batchId: z.string().min(1),
  quantity: z.number().int().positive(),
  expiryDay: z.number().int().positive(),
});

const transferReceiveSchema = z.object({
  receivedQty: z.number().int().positive().optional(),
});

const poReceiveSchema = z.object({
  batchId: z.string().min(1),
  expiryDay: z.number().int().positive(),
});

const integrationSyncSchema = z.object({
  dispensing: z
    .array(
      z.object({
        facilityId: z.string().min(1),
        medicineId: z.string().min(1),
        quantity: z.number().int().positive(),
        batchId: z.string().optional(),
      }),
    )
    .max(500)
    .default([]),
  batches: z
    .array(
      z.object({
        facilityId: z.string().min(1),
        medicineId: z.string().min(1),
        batchId: z.string().min(1),
        quantity: z.number().int().positive(),
        expiryDay: z.number().int().positive(),
      }),
    )
    .max(500)
    .default([]),
});

export function registerOperationRoutes(
  app: Hono,
  env: AppEnv,
  store: Store,
  auth: AuthMiddleware,
  prodDeps: ProdAuthDeps & { aiFetchImpl?: typeof fetch },
): void {
  app.get('/api/dashboard', auth, async (c) => {
    const actor = c.get('user');
    if (actor.role === 'PHARMACIST' && !actor.facilityId) {
      return c.json({ error: 'Pharmacist account has no assigned facility' }, 403);
    }
    const state = await store.getState();
    const intelligence = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const filtered = filterDashboardForActor(state, intelligence, actor);
    return c.json({
      scenarioId: state.scenarioId,
      currentSimDay: state.currentSimDay,
      ...filtered,
    });
  });

  app.post(
    '/api/transfers/:id/decide',
    auth,
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const proposalId = c.req.param('id');
      const parsed = transferDecisionSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'Invalid transfer decision payload' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const snapshot = analyzeCoreIntelligence(
        state.dataset,
        state.inTransit,
        state.rejectedPairs,
        state.scheduledOrders,
      );
      const proposal = snapshot.proposals.find((p) => p.id === proposalId);
      if (!proposal) {
        return c.json({ error: 'Transfer proposal not found or already resolved' }, 404);
      }

      let nextState = state;
      if (parsed.data.action === 'REJECT') {
        const pairKey = `${proposal.fromFacilityId}::${proposal.toFacilityId}::${proposal.medicineId}`;
        const nextAudit = appendAuditEntry(
          state.auditLog,
          state.currentSimDay,
          actor,
          'TRANSFER_REJECTED',
          proposal.id,
          `Rejected ${proposal.quantity}u ${proposal.medicineName} (${proposal.fromFacilityName} -> ${proposal.toFacilityName})${parsed.data.note ? `: ${parsed.data.note}` : ''}`,
        );
        nextState = {
          ...state,
          rejectedPairs: [...state.rejectedPairs, pairKey],
          auditLog: nextAudit,
        };
      } else {
        const requestedQty =
          parsed.data.action === 'MODIFY'
            ? (parsed.data.quantity ?? proposal.quantity)
            : proposal.quantity;
        const med = state.dataset.medicines.find((m) => m.id === proposal.medicineId);
        if (!med) return c.json({ error: 'Medicine not found' }, 404);

        const check = validateTransferQuantity(
          state.dataset,
          snapshot.forecasts,
          proposal,
          requestedQty,
          med,
          state.inTransit,
        );
        if (!check.valid) {
          return c.json({ error: check.reason ?? 'Transfer constraint violated' }, 400);
        }

        let batchExpiry = state.currentSimDay + 30;
        const updatedBatches = state.dataset.batches
          .map((b) => {
            if (b.id === proposal.batchId) {
              batchExpiry = b.expiryDay;
              return { ...b, quantity: b.quantity - requestedQty };
            }
            return b;
          })
          .filter((b) => b.quantity > 0);

        const shipment = {
          id: `shp-${crypto.randomUUID().slice(0, 8)}`,
          proposalId: proposal.id,
          fromFacilityId: proposal.fromFacilityId,
          fromFacilityName: proposal.fromFacilityName,
          toFacilityId: proposal.toFacilityId,
          toFacilityName: proposal.toFacilityName,
          medicineId: proposal.medicineId,
          medicineName: proposal.medicineName,
          batchId: proposal.batchId,
          quantity: requestedQty,
          expiryDay: batchExpiry,
          dispatchedDay: state.currentSimDay,
          arrivalDay: state.currentSimDay + proposal.transitDays,
          delayedDays: 0,
        };

        const actionType =
          parsed.data.action === 'MODIFY' ? 'TRANSFER_MODIFIED' : 'TRANSFER_APPROVED';
        const nextAudit = appendAuditEntry(
          state.auditLog,
          state.currentSimDay,
          actor,
          actionType,
          shipment.id,
          `${actionType === 'TRANSFER_MODIFIED' ? 'Modified & approved' : 'Approved'} ${requestedQty}u ${proposal.medicineName} from ${proposal.fromFacilityName} to ${proposal.toFacilityName} (Batch ${proposal.batchId}, ETA Day ${shipment.arrivalDay})`,
        );

        nextState = {
          ...state,
          dataset: { ...state.dataset, batches: updatedBatches },
          inTransit: [...state.inTransit, shipment],
          auditLog: nextAudit,
        };
      }

      await store.setState(nextState);
      return c.json(dashboardPayload(nextState));
    },
  );

  app.post(
    '/api/procurement/:id/approve',
    auth,
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const recId = c.req.param('id');
      const state = await store.getState();
      const actor = c.get('user');
      const snapshot = analyzeCoreIntelligence(
        state.dataset,
        state.inTransit,
        state.rejectedPairs,
        state.scheduledOrders,
      );
      const rec = snapshot.procurement.find((p) => p.id === recId);
      if (!rec) {
        return c.json({ error: 'Procurement recommendation not found' }, 404);
      }

      const po = {
        id: `po-${crypto.randomUUID().slice(0, 8)}`,
        recommendationId: rec.id,
        facilityId: rec.facilityId,
        facilityName: rec.facilityName,
        medicineId: rec.medicineId,
        medicineName: rec.medicineName,
        quantity: rec.recommendedOrderQty,
        orderedDay: state.currentSimDay,
        arrivalDay: rec.expectedArrivalDay,
        estimatedCost: rec.estimatedCost,
      };

      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'PO_APPROVED',
        po.id,
        `Approved PO ${po.id} for ${po.quantity}u ${po.medicineName} at ${po.facilityName} ($${po.estimatedCost}, ETA Day ${po.arrivalDay})`,
      );

      const nextState = {
        ...state,
        scheduledOrders: [...state.scheduledOrders, po],
        auditLog: nextAudit,
      };
      await store.setState(nextState);
      return c.json(dashboardPayload(nextState));
    },
  );

  app.post(
    '/api/operations/authorize-check',
    auth,
    requireRole(['DIRECTOR', 'OFFICER']),
    (c) => {
      const user = c.get('user');
      return c.json({ authorized: true, actor: user });
    },
  );

  app.post(
    '/api/operations/dispense',
    auth,
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const parsed = dispenseSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'Invalid dispensing payload' }, 400);
      }

      const actor = c.get('user');
      if (!hasFacilityAccess(actor, parsed.data.facilityId)) {
        return c.json({ error: 'Forbidden: facility outside your assigned scope' }, 403);
      }

      const state = await store.getState();
      const fac = state.dataset.facilities.find((f) => f.id === parsed.data.facilityId);
      const med = state.dataset.medicines.find((m) => m.id === parsed.data.medicineId);
      if (!fac || !med) {
        return c.json({ error: 'Facility or medicine not found' }, 404);
      }

      const result = recordDispensing(state.dataset, parsed.data);
      if (result.dispensedUnits === 0) {
        return c.json({ error: `No available stock of ${med.name} at ${fac.name}` }, 400);
      }

      const note =
        result.unfulfilledUnits > 0
          ? ` (${result.unfulfilledUnits}u unfulfilled due to insufficient stock)`
          : '';
      const nextAudit = appendAuditEntry(
        state.auditLog,
        result.dataset.currentSimDay,
        actor,
        'STOCK_DISPENSED',
        `${fac.id}:${med.id}`,
        `Dispensed ${result.dispensedUnits}u ${med.name} at ${fac.name}${note}`,
      );

      const nextState = {
        ...state,
        dataset: result.dataset,
        auditLog: nextAudit,
      };
      await store.setState(nextState);

      const payload = dashboardPayload(nextState);
      let waitUntil: ((p: Promise<unknown>) => void) | undefined;
      try {
        waitUntil = c.executionCtx.waitUntil.bind(c.executionCtx);
      } catch {
        // No ExecutionContext in Node runtime
      }
      dispatchCriticalAlerts(env, payload.intelligence, prodDeps.aiFetchImpl, waitUntil);
      return c.json(payload);
    },
  );

  app.post(
    '/api/operations/receive-batch',
    auth,
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const parsed = receiveBatchSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'Invalid batch receipt payload' }, 400);
      }

      const actor = c.get('user');
      if (!hasFacilityAccess(actor, parsed.data.facilityId)) {
        return c.json({ error: 'Forbidden: facility outside your assigned scope' }, 403);
      }

      const state = await store.getState();
      const fac = state.dataset.facilities.find((f) => f.id === parsed.data.facilityId);
      const med = state.dataset.medicines.find((m) => m.id === parsed.data.medicineId);
      if (!fac || !med) {
        return c.json({ error: 'Facility or medicine not found' }, 404);
      }

      const nextDataset = receiveBatch(state.dataset, parsed.data);
      const nextAudit = appendAuditEntry(
        state.auditLog,
        nextDataset.currentSimDay,
        actor,
        'BATCH_RECEIVED',
        parsed.data.batchId,
        `Received ${parsed.data.quantity}u ${med.name} (Batch ${parsed.data.batchId}, Exp Day ${parsed.data.expiryDay}) at ${fac.name}`,
      );

      const nextState = {
        ...state,
        dataset: nextDataset,
        auditLog: nextAudit,
      };
      await store.setState(nextState);
      return c.json(dashboardPayload(nextState));
    },
  );

  app.post(
    '/api/transfers/:id/receive',
    auth,
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const shipmentId = c.req.param('id');
      const parsed = transferReceiveSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) {
        return c.json({ error: 'Invalid transfer receipt payload' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const existing = state.inTransit.find((s) => s.id === shipmentId);
      if (!existing) {
        return c.json({ error: 'In-transit shipment not found' }, 404);
      }
      if (!hasFacilityAccess(actor, existing.toFacilityId)) {
        return c.json({ error: 'Forbidden: receiving facility outside your assigned scope' }, 403);
      }

      const res = confirmTransferReceipt(
        state.dataset,
        state.inTransit,
        shipmentId,
        parsed.data.receivedQty,
      );
      const lossNote =
        res.transitLossUnits > 0 ? ` (${res.transitLossUnits}u transit loss recorded)` : '';
      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'TRANSFER_RECEIVED',
        shipmentId,
        `Confirmed delivery of ${res.receivedUnits}u ${existing.medicineName} at ${existing.toFacilityName} from ${existing.fromFacilityName}${lossNote}`,
      );

      const nextState = {
        ...state,
        dataset: res.dataset,
        inTransit: res.inTransit,
        auditLog: nextAudit,
      };
      await store.setState(nextState);
      return c.json(dashboardPayload(nextState));
    },
  );

  app.post(
    '/api/procurement/:id/receive',
    auth,
    requireRole(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
    async (c) => {
      const poId = c.req.param('id');
      const parsed = poReceiveSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'batchId and expiryDay are required' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const po = state.scheduledOrders.find((o) => o.id === poId);
      if (!po) {
        return c.json({ error: 'Scheduled purchase order not found' }, 404);
      }
      if (!hasFacilityAccess(actor, po.facilityId)) {
        return c.json({ error: 'Forbidden: facility outside your assigned scope' }, 403);
      }

      const nextDataset = receiveBatch(state.dataset, {
        facilityId: po.facilityId,
        medicineId: po.medicineId,
        batchId: parsed.data.batchId,
        quantity: po.quantity,
        expiryDay: parsed.data.expiryDay,
      });

      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'PO_RECEIVED',
        po.id,
        `Received PO ${po.id}: ${po.quantity}u ${po.medicineName} at ${po.facilityName} (Batch ${parsed.data.batchId}, Exp Day ${parsed.data.expiryDay})`,
      );

      const nextState = {
        ...state,
        dataset: nextDataset,
        scheduledOrders: state.scheduledOrders.filter((o) => o.id !== poId),
        auditLog: nextAudit,
      };
      await store.setState(nextState);
      return c.json(dashboardPayload(nextState));
    },
  );

  app.post('/api/integrations/sync', async (c) => {
    const expectedKey = env.INTEGRATION_API_KEY.trim();
    const authHeader = c.req.header('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenHash = crypto.createHash('sha256').update(token).digest();
    const expectedHash = crypto.createHash('sha256').update(expectedKey).digest();
    if (!expectedKey || !crypto.timingSafeEqual(tokenHash, expectedHash)) {
      return c.json({ error: 'Unauthorized integration token' }, 401);
    }

    const parsed = integrationSyncSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid integration sync payload' }, 400);
    }

    const state = await store.getState();
    const facIds = new Set(state.dataset.facilities.map((f) => f.id));
    const medIds = new Set(state.dataset.medicines.map((m) => m.id));
    for (const item of [...parsed.data.dispensing, ...parsed.data.batches]) {
      if (!facIds.has(item.facilityId) || !medIds.has(item.medicineId)) {
        return c.json(
          { error: `Unknown facilityId (${item.facilityId}) or medicineId (${item.medicineId})` },
          400,
        );
      }
    }

    let nextDataset = state.dataset;
    let totalDispensed = 0;
    let totalBatches = 0;

    for (const d of parsed.data.dispensing) {
      const res = recordDispensing(nextDataset, d);
      nextDataset = res.dataset;
      totalDispensed += res.dispensedUnits;
    }

    for (const b of parsed.data.batches) {
      nextDataset = receiveBatch(nextDataset, b);
      totalBatches += 1;
    }

    const systemActor: SessionUser = {
      id: 'integration-erp',
      email: 'erp-sync@medpulse.local',
      name: 'ERP/POS Integration',
      role: 'DIRECTOR',
    };
    const nextAudit = appendAuditEntry(
      state.auditLog,
      nextDataset.currentSimDay,
      systemActor,
      'INTEGRATION_SYNCED',
      'erp-sync',
      `Synced ${totalDispensed}u dispensed and ${totalBatches} batch receipts from external ERP/POS`,
    );

    const nextState = {
      ...state,
      dataset: nextDataset,
      auditLog: nextAudit,
    };
    await store.setState(nextState);

    const nextIntel = analyzeCoreIntelligence(
      nextState.dataset,
      nextState.inTransit,
      nextState.rejectedPairs,
      nextState.scheduledOrders,
    );
    let waitUntil: ((p: Promise<unknown>) => void) | undefined;
    try {
      waitUntil = c.executionCtx.waitUntil.bind(c.executionCtx);
    } catch {
      // No ExecutionContext in Node runtime
    }
    dispatchCriticalAlerts(env, nextIntel, prodDeps.aiFetchImpl, waitUntil);

    return c.json({
      syncedDispensedUnits: totalDispensed,
      syncedBatches: totalBatches,
      kpis: nextIntel.kpis,
      criticalBriefings: nextIntel.briefings.filter((b) => b.severity === 'CRITICAL').length,
    });
  });
}
