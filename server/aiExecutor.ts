import crypto from 'node:crypto';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { validateTransferQuantity } from '../src/engine/redistribution.js';
import { advanceSimulationDays } from '../src/engine/simulator.js';
import { applyShockEvent } from '../src/engine/shocks.js';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { createRegionalPreset } from '../src/data/regionalPreset.js';
import type { IntelligenceSnapshot } from '../src/engine/types.js';
import { appendAuditEntry } from './audit.js';
import type { SessionUser } from './auth.js';
import type { Store } from './store.js';
import type { CopilotCommand } from './ai.js';

export interface ExecutedActionResult {
  actionStatus: 'EXECUTED' | 'BLOCKED' | 'NONE';
  actionTaken?: string;
  dashboard?: {
    scenarioId: string;
    currentSimDay: number;
    dataset: ReturnType<Store['getState']>['dataset'];
    inTransit: ReturnType<Store['getState']>['inTransit'];
    scheduledOrders: ReturnType<Store['getState']>['scheduledOrders'];
    auditLog: ReturnType<Store['getState']>['auditLog'];
    intelligence: IntelligenceSnapshot;
  };
}

function buildDashboard(store: Store) {
  const updated = store.getState();
  const intelligence = analyzeCoreIntelligence(
    updated.dataset,
    updated.inTransit,
    updated.rejectedPairs,
    updated.scheduledOrders,
  );
  return {
    scenarioId: updated.scenarioId,
    currentSimDay: updated.currentSimDay,
    dataset: updated.dataset,
    inTransit: updated.inTransit,
    scheduledOrders: updated.scheduledOrders,
    auditLog: updated.auditLog,
    intelligence,
  };
}

export function describeCopilotCommand(
  command: CopilotCommand | undefined,
  snapshot: IntelligenceSnapshot,
): string | null {
  if (!command || command.type === 'NONE') return null;
  if (command.type === 'STEP_SIMULATION') {
    return `Advance simulation clock +${command.days}d (to Day ${snapshot.currentSimDay + command.days})`;
  }
  if (command.type === 'LOAD_SCENARIO') {
    return `Switch active scenario to ${command.scenarioId}`;
  }
  if (command.type === 'RESET_SCENARIO') {
    return 'Reset active scenario to Day 0 baseline';
  }
  if (command.type === 'INJECT_SHOCK') {
    return `Inject ${command.shockType} disruption shock`;
  }
  if (command.type === 'DECIDE_TRANSFER') {
    const prop =
      snapshot.proposals.find((p) => p.id === command.proposalId) ?? snapshot.proposals[0];
    if (!prop) return `${command.action} transfer proposal`;
    const qty = command.action === 'MODIFY' ? (command.quantity ?? prop.quantity) : prop.quantity;
    return `${command.action} transfer: ${qty}u ${prop.medicineName} (${prop.fromFacilityName} → ${prop.toFacilityName})`;
  }
  if (command.type === 'APPROVE_PROCUREMENT') {
    const rec =
      snapshot.procurement.find((r) => r.id === command.recommendationId) ?? snapshot.procurement[0];
    if (!rec) return 'Approve procurement order';
    return `Approve PO: ${rec.recommendedOrderQty}u ${rec.medicineName} for ${rec.facilityName}`;
  }
  return null;
}

export function executeCopilotCommand(
  command: CopilotCommand | undefined,
  store: Store,
  actor: SessionUser,
  snapshot: IntelligenceSnapshot,
): ExecutedActionResult {
  if (!command || command.type === 'NONE') {
    return { actionStatus: 'NONE' };
  }

  if (actor.role === 'PHARMACIST') {
    return {
      actionStatus: 'BLOCKED',
      actionTaken: 'Blocked: PHARMACIST role is read-only (requires OFFICER or DIRECTOR).',
    };
  }

  const directorOnly =
    command.type === 'INJECT_SHOCK' ||
    command.type === 'LOAD_SCENARIO' ||
    command.type === 'RESET_SCENARIO';
  if (directorOnly && actor.role !== 'DIRECTOR') {
    return {
      actionStatus: 'BLOCKED',
      actionTaken: `Blocked: ${command.type} requires DIRECTOR role.`,
    };
  }

  const aiActor: SessionUser = { ...actor, name: `${actor.name} (AI Copilot)` };
  const state = store.getState();

  if (command.type === 'STEP_SIMULATION') {
    const result = advanceSimulationDays(
      state.dataset,
      state.inTransit,
      state.scheduledOrders,
      command.days,
    );
    const nextAudit = appendAuditEntry(
      state.auditLog,
      result.dataset.currentSimDay,
      aiActor,
      'SIM_STEPPED',
      `day-${result.dataset.currentSimDay}`,
      `AI Copilot advanced +${command.days}d to Day ${result.dataset.currentSimDay} (delivered ${result.deliveredShipments} transfers, ${result.deliveredOrders} POs)`,
    );
    store.setState({
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: result.inTransit,
      scheduledOrders: result.scheduledOrders,
      rejectedPairs: [],
      auditLog: nextAudit,
    });
    return {
      actionStatus: 'EXECUTED',
      actionTaken: `Advanced simulation +${command.days}d to Day ${result.dataset.currentSimDay}.`,
      dashboard: buildDashboard(store),
    };
  }

  if (command.type === 'LOAD_SCENARIO') {
    const dataset =
      command.scenarioId === 'regional-6-facility'
        ? createRegionalPreset()
        : createClassicPreset();
    const nextAudit = appendAuditEntry(
      state.auditLog,
      0,
      aiActor,
      'SCENARIO_CHANGED',
      command.scenarioId,
      `AI Copilot switched scenario to ${command.scenarioId}`,
    );
    store.setState({
      ...state,
      scenarioId: command.scenarioId,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });
    return {
      actionStatus: 'EXECUTED',
      actionTaken: `Switched active scenario to ${command.scenarioId}.`,
      dashboard: buildDashboard(store),
    };
  }

  if (command.type === 'RESET_SCENARIO') {
    const dataset =
      state.scenarioId === 'regional-6-facility'
        ? createRegionalPreset()
        : createClassicPreset();
    const nextAudit = appendAuditEntry(
      state.auditLog,
      0,
      aiActor,
      'SCENARIO_CHANGED',
      state.scenarioId,
      `AI Copilot reset ${state.scenarioId} to Day 0 baseline`,
    );
    store.setState({
      ...state,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    });
    return {
      actionStatus: 'EXECUTED',
      actionTaken: `Reset ${state.scenarioId} to Day 0 baseline.`,
      dashboard: buildDashboard(store),
    };
  }

  if (command.type === 'INJECT_SHOCK') {
    const fac =
      state.dataset.facilities.find((f) =>
        command.facilityQuery
          ? f.name.toLowerCase().includes(command.facilityQuery.toLowerCase()) ||
            f.id.toLowerCase() === command.facilityQuery.toLowerCase()
          : false,
      ) ?? state.dataset.facilities[0];
    const med =
      state.dataset.medicines.find((m) =>
        command.medicineQuery
          ? m.name.toLowerCase().includes(command.medicineQuery.toLowerCase()) ||
            m.id.toLowerCase() === command.medicineQuery.toLowerCase()
          : false,
      ) ?? state.dataset.medicines[0];

    const route = state.dataset.routes[0];
    const payload =
      command.shockType === 'SUPPLY_DELAY'
        ? {
            type: 'SUPPLIER_DELAY' as const,
            medicineId: med?.id ?? 'med-x',
            extraDays: command.delayDays ?? 3,
          }
        : command.shockType === 'BATCH_SPOILAGE' && route
          ? {
              type: 'ROUTE_DISRUPTION' as const,
              fromFacilityId: route.fromFacilityId,
              toFacilityId: route.toFacilityId,
            }
          : {
              type: 'DEMAND_SPIKE' as const,
              facilityId: fac?.id ?? 'fac-a',
              medicineId: med?.id ?? 'med-x',
              multiplier: command.multiplier ?? 2.0,
            };

    const result = applyShockEvent(
      state.dataset,
      state.inTransit,
      state.scheduledOrders,
      payload,
    );
    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      aiActor,
      'SHOCK_INJECTED',
      command.shockType,
      `AI Copilot injected ${result.summary}`,
    );
    store.setState({
      ...state,
      dataset: result.dataset,
      inTransit: result.inTransit,
      scheduledOrders: result.scheduledOrders,
      auditLog: nextAudit,
    });
    return {
      actionStatus: 'EXECUTED',
      actionTaken: `Injected shock: ${result.summary}`,
      dashboard: buildDashboard(store),
    };
  }

  if (command.type === 'DECIDE_TRANSFER') {
    const proposal =
      snapshot.proposals.find((p) => p.id === command.proposalId) ??
      snapshot.proposals.find((p) => {
        const fromOk =
          !command.fromFacilityQuery ||
          p.fromFacilityName.toLowerCase().includes(command.fromFacilityQuery.toLowerCase());
        const toOk =
          !command.toFacilityQuery ||
          p.toFacilityName.toLowerCase().includes(command.toFacilityQuery.toLowerCase());
        const medOk =
          !command.medicineQuery ||
          p.medicineName.toLowerCase().includes(command.medicineQuery.toLowerCase());
        return fromOk && toOk && medOk;
      }) ??
      snapshot.proposals[0];

    if (!proposal) {
      return {
        actionStatus: 'BLOCKED',
        actionTaken: 'No eligible active transfer proposal found to act upon.',
      };
    }

    if (command.action === 'REJECT') {
      const pairKey = `${proposal.fromFacilityId}::${proposal.toFacilityId}::${proposal.medicineId}`;
      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        aiActor,
        'TRANSFER_REJECTED',
        proposal.id,
        `AI Copilot rejected ${proposal.quantity}u ${proposal.medicineName} (${proposal.fromFacilityName} -> ${proposal.toFacilityName})`,
      );
      store.setState({
        ...state,
        rejectedPairs: [...state.rejectedPairs, pairKey],
        auditLog: nextAudit,
      });
      return {
        actionStatus: 'EXECUTED',
        actionTaken: `Rejected transfer ${proposal.fromFacilityName} -> ${proposal.toFacilityName} (${proposal.quantity}u ${proposal.medicineName}).`,
        dashboard: buildDashboard(store),
      };
    }

    const requestedQty =
      command.action === 'MODIFY' ? (command.quantity ?? proposal.quantity) : proposal.quantity;
    const med = state.dataset.medicines.find((m) => m.id === proposal.medicineId);
    if (!med) {
      return { actionStatus: 'BLOCKED', actionTaken: 'Medicine metadata missing.' };
    }
    const check = validateTransferQuantity(
      state.dataset,
      snapshot.forecasts,
      proposal,
      requestedQty,
      med,
    );
    if (!check.valid) {
      return {
        actionStatus: 'BLOCKED',
        actionTaken: check.reason ?? 'Transfer constraint violated.',
      };
    }

    let batchExpiry = state.currentSimDay + 30;
    const updatedBatches = state.dataset.batches
      .map((b) => {
        if (b.id === proposal.batchId) {
          batchExpiry = b.expiryDay;
          return { ...b, quantity: Math.max(0, Math.round(b.quantity - requestedQty)) };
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

    const actionType = command.action === 'MODIFY' ? 'TRANSFER_MODIFIED' : 'TRANSFER_APPROVED';
    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      aiActor,
      actionType,
      shipment.id,
      `AI Copilot ${actionType === 'TRANSFER_MODIFIED' ? 'modified & approved' : 'approved'} ${requestedQty}u ${proposal.medicineName} (${proposal.fromFacilityName} -> ${proposal.toFacilityName}, Batch ${proposal.batchId}, ETA Day ${shipment.arrivalDay})`,
    );

    store.setState({
      ...state,
      dataset: { ...state.dataset, batches: updatedBatches },
      inTransit: [...state.inTransit, shipment],
      auditLog: nextAudit,
    });
    return {
      actionStatus: 'EXECUTED',
      actionTaken: `Approved ${requestedQty}u ${proposal.medicineName} transfer (${proposal.fromFacilityName} -> ${proposal.toFacilityName}, ETA Day ${shipment.arrivalDay}).`,
      dashboard: buildDashboard(store),
    };
  }

  if (command.type === 'APPROVE_PROCUREMENT') {
    const rec =
      snapshot.procurement.find((r) => r.id === command.recommendationId) ??
      snapshot.procurement.find((r) => {
        const facOk =
          !command.facilityQuery ||
          r.facilityName.toLowerCase().includes(command.facilityQuery.toLowerCase());
        const medOk =
          !command.medicineQuery ||
          r.medicineName.toLowerCase().includes(command.medicineQuery.toLowerCase());
        return facOk && medOk;
      }) ??
      snapshot.procurement[0];

    if (!rec) {
      return {
        actionStatus: 'BLOCKED',
        actionTaken: 'No pending procurement recommendation found.',
      };
    }

    const arrivalDay = state.currentSimDay + rec.leadTimeDays;
    const order = {
      id: `po-${crypto.randomUUID().slice(0, 8)}`,
      recommendationId: rec.id,
      facilityId: rec.facilityId,
      facilityName: rec.facilityName,
      medicineId: rec.medicineId,
      medicineName: rec.medicineName,
      quantity: rec.recommendedOrderQty,
      estimatedCost: rec.estimatedCost,
      orderedDay: state.currentSimDay,
      arrivalDay,
    };

    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      aiActor,
      'PO_APPROVED',
      order.id,
      `AI Copilot approved PO for ${order.quantity}u ${order.medicineName} at ${order.facilityName} (ETA Day ${order.arrivalDay})`,
    );

    store.setState({
      ...state,
      scheduledOrders: [...state.scheduledOrders, order],
      auditLog: nextAudit,
    });
    return {
      actionStatus: 'EXECUTED',
      actionTaken: `Approved PO for ${order.quantity}u ${order.medicineName} at ${order.facilityName} (ETA Day ${order.arrivalDay}).`,
      dashboard: buildDashboard(store),
    };
  }

  return { actionStatus: 'NONE' };
}
