import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
import type { AppEnv } from './env.js';
import type { UserStatus } from './auth.js';
import {
  CURRENT_SCHEMA_VERSION,
  SCHEMA_DDL,
  createInitialSeedState,
  type Store,
  type StoreState,
  type SyncStore,
} from './storeSchema.js';
import type {
  AuditLogEntry,
  Batch,
  ConsumptionRecord,
  Facility,
  FacilityType,
  InTransitShipment,
  Medicine,
  MedicineCriticality,
  NetworkDataset,
  OperatorRole,
  ScheduledPurchaseOrder,
  TransportRoute,
} from '../src/engine/types.js';

export { CURRENT_SCHEMA_VERSION, type Store, type StoreState, type SyncStore };

function getDbVersion(db: DatabaseSyncType): number {
  const tableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'")
    .get();
  if (!tableExists) return 0;
  const row = db.prepare('SELECT MAX(version) AS v FROM _migrations').get();
  return typeof row?.v === 'number' ? row.v : 0;
}

function readStateFromDb(db: DatabaseSyncType): StoreState | null {
  const row = db.prepare('SELECT * FROM app_state WHERE id = 1').get();
  if (!row) return null;

  const users = db
    .prepare('SELECT id, email, name, role, password_hash, facility_id, status FROM users')
    .all()
    .map((u) => ({
      id: String(u.id),
      email: String(u.email),
      name: String(u.name),
      role: String(u.role) as OperatorRole,
      passwordHash: String(u.password_hash),
      ...(u.facility_id ? { facilityId: String(u.facility_id) } : {}),
      status: (u.status ? String(u.status) : 'ACTIVE') as UserStatus,
    }));

  const auditLog = db
    .prepare('SELECT * FROM audit_log ORDER BY seq DESC LIMIT 250')
    .all()
    .map((a) => ({
      id: String(a.id),
      simDay: Number(a.sim_day),
      timestampIso: String(a.timestamp_iso),
      actorName: String(a.actor_name),
      actorRole: String(a.actor_role) as OperatorRole,
      action: String(a.action) as AuditLogEntry['action'],
      targetId: String(a.target_id),
      summary: String(a.summary),
    }));

  const facilities: Facility[] = db
    .prepare('SELECT * FROM facilities')
    .all()
    .map((f) => ({
      id: String(f.id),
      name: String(f.name),
      type: String(f.type) as FacilityType,
      region: String(f.region),
      maxStorageUnits: Number(f.max_storage_units),
      coldChainEnabled: Number(f.cold_chain_enabled) === 1,
    }));

  const medicines: Medicine[] = db
    .prepare('SELECT * FROM medicines')
    .all()
    .map((m) => ({
      id: String(m.id),
      name: String(m.name),
      category: String(m.category),
      unit: String(m.unit),
      unitCost: Number(m.unit_cost),
      criticality: String(m.criticality) as MedicineCriticality,
      requiresColdChain: Number(m.requires_cold_chain) === 1,
      supplierLeadTimeDays: Number(m.supplier_lead_time_days),
      minOrderQty: Number(m.min_order_qty),
    }));

  const batches: Batch[] = db
    .prepare('SELECT * FROM batches')
    .all()
    .map((b) => ({
      id: String(b.id),
      facilityId: String(b.facility_id),
      medicineId: String(b.medicine_id),
      quantity: Number(b.quantity),
      expiryDay: Number(b.expiry_day),
      receivedDay: Number(b.received_day),
    }));

  const consumption: ConsumptionRecord[] = db
    .prepare('SELECT * FROM consumption_history')
    .all()
    .map((c) => ({
      facilityId: String(c.facility_id),
      medicineId: String(c.medicine_id),
      dailyHistory: JSON.parse(String(c.daily_history_json)) as number[],
      ...(c.last_dispense_day !== null && c.last_dispense_day !== undefined
        ? { lastDispenseDay: Number(c.last_dispense_day) }
        : {}),
    }));

  const routes: TransportRoute[] = db
    .prepare('SELECT * FROM transport_routes')
    .all()
    .map((r) => ({
      fromFacilityId: String(r.from_facility_id),
      toFacilityId: String(r.to_facility_id),
      distanceKm: Number(r.distance_km),
      transitDays: Number(r.transit_days),
      maxTransferUnits: Number(r.max_transfer_units),
      coldChainCapable: Number(r.cold_chain_capable) === 1,
      costPerUnit: Number(r.cost_per_unit),
      ...(Number(r.disrupted) === 1 ? { disrupted: true } : {}),
    }));

  const inTransit: InTransitShipment[] = db
    .prepare('SELECT * FROM in_transit_shipments')
    .all()
    .map((s) => ({
      id: String(s.id),
      proposalId: String(s.proposal_id),
      fromFacilityId: String(s.from_facility_id),
      fromFacilityName: String(s.from_facility_name),
      toFacilityId: String(s.to_facility_id),
      toFacilityName: String(s.to_facility_name),
      medicineId: String(s.medicine_id),
      medicineName: String(s.medicine_name),
      batchId: String(s.batch_id),
      quantity: Number(s.quantity),
      expiryDay: Number(s.expiry_day),
      dispatchedDay: Number(s.dispatched_day),
      arrivalDay: Number(s.arrival_day),
      delayedDays: Number(s.delayed_days),
    }));

  const scheduledOrders: ScheduledPurchaseOrder[] = db
    .prepare('SELECT * FROM scheduled_orders')
    .all()
    .map((o) => ({
      id: String(o.id),
      recommendationId: String(o.recommendation_id),
      facilityId: String(o.facility_id),
      facilityName: String(o.facility_name),
      medicineId: String(o.medicine_id),
      medicineName: String(o.medicine_name),
      quantity: Number(o.quantity),
      orderedDay: Number(o.ordered_day),
      arrivalDay: Number(o.arrival_day),
      estimatedCost: Number(o.estimated_cost),
    }));

  const rejectedPairs = db
    .prepare('SELECT pair_key FROM rejected_pairs')
    .all()
    .map((r) => String(r.pair_key));

  const scenarioId =
    row.scenario_id === 'regional-6-facility' ? 'regional-6-facility' : 'classic-3-facility';
  const currentSimDay = Number(row.current_sim_day);

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    version: typeof row.version === 'number' ? row.version : 1,
    scenarioId,
    currentSimDay,
    seeded: Number(row.seeded) === 1,
    users,
    dataset: {
      scenarioId,
      currentSimDay,
      ...(row.anchor_date_iso ? { anchorDateIso: String(row.anchor_date_iso) } : {}),
      facilities,
      medicines,
      batches,
      consumption,
      routes,
    },
    inTransit,
    rejectedPairs,
    scheduledOrders,
    auditLog,
    otpTokens: row.otp_tokens_json
      ? (JSON.parse(String(row.otp_tokens_json)) as StoreState['otpTokens'])
      : {},
  };
}

function writeStateToDb(
  db: DatabaseSyncType,
  state: StoreState,
  prevState: StoreState | null,
): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO app_state (
        id, version, scenario_id, current_sim_day, anchor_date_iso, seeded, otp_tokens_json
      ) VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        version = excluded.version,
        scenario_id = excluded.scenario_id,
        current_sim_day = excluded.current_sim_day,
        anchor_date_iso = excluded.anchor_date_iso,
        seeded = excluded.seeded,
        otp_tokens_json = excluded.otp_tokens_json`,
    ).run(
      (state.version ?? prevState?.version ?? 0) + 1,
      state.scenarioId,
      state.currentSimDay,
      state.dataset.anchorDateIso ?? null,
      state.seeded ? 1 : 0,
      JSON.stringify(state.otpTokens ?? {}),
    );

    if (!prevState || state.dataset.facilities !== prevState.dataset.facilities) {
      db.exec('DELETE FROM facilities');
      const ins = db.prepare(
        'INSERT INTO facilities (id, name, type, region, max_storage_units, cold_chain_enabled) VALUES (?, ?, ?, ?, ?, ?)',
      );
      for (const f of state.dataset.facilities) {
        ins.run(f.id, f.name, f.type, f.region, f.maxStorageUnits, f.coldChainEnabled ? 1 : 0);
      }
    }

    if (!prevState || state.dataset.medicines !== prevState.dataset.medicines) {
      db.exec('DELETE FROM medicines');
      const ins = db.prepare(
        'INSERT INTO medicines (id, name, category, unit, unit_cost, criticality, requires_cold_chain, supplier_lead_time_days, min_order_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const m of state.dataset.medicines) {
        ins.run(
          m.id,
          m.name,
          m.category,
          m.unit,
          m.unitCost,
          m.criticality,
          m.requiresColdChain ? 1 : 0,
          m.supplierLeadTimeDays,
          m.minOrderQty,
        );
      }
    }

    if (!prevState || state.dataset.batches !== prevState.dataset.batches) {
      db.exec('DELETE FROM batches');
      const ins = db.prepare(
        'INSERT INTO batches (id, facility_id, medicine_id, quantity, expiry_day, received_day) VALUES (?, ?, ?, ?, ?, ?)',
      );
      for (const b of state.dataset.batches) {
        ins.run(b.id, b.facilityId, b.medicineId, b.quantity, b.expiryDay, b.receivedDay);
      }
    }

    if (!prevState || state.dataset.consumption !== prevState.dataset.consumption) {
      db.exec('DELETE FROM consumption_history');
      const ins = db.prepare(
        'INSERT INTO consumption_history (facility_id, medicine_id, daily_history_json, last_dispense_day) VALUES (?, ?, ?, ?)',
      );
      for (const c of state.dataset.consumption) {
        ins.run(
          c.facilityId,
          c.medicineId,
          JSON.stringify(c.dailyHistory),
          c.lastDispenseDay ?? null,
        );
      }
    }

    if (!prevState || state.dataset.routes !== prevState.dataset.routes) {
      db.exec('DELETE FROM transport_routes');
      const ins = db.prepare(
        'INSERT INTO transport_routes (from_facility_id, to_facility_id, distance_km, transit_days, max_transfer_units, cold_chain_capable, cost_per_unit, disrupted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const r of state.dataset.routes) {
        ins.run(
          r.fromFacilityId,
          r.toFacilityId,
          r.distanceKm,
          r.transitDays,
          r.maxTransferUnits,
          r.coldChainCapable ? 1 : 0,
          r.costPerUnit,
          r.disrupted ? 1 : 0,
        );
      }
    }

    if (!prevState || state.inTransit !== prevState.inTransit) {
      db.exec('DELETE FROM in_transit_shipments');
      const ins = db.prepare(
        'INSERT INTO in_transit_shipments (id, proposal_id, from_facility_id, from_facility_name, to_facility_id, to_facility_name, medicine_id, medicine_name, batch_id, quantity, expiry_day, dispatched_day, arrival_day, delayed_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const s of state.inTransit) {
        ins.run(
          s.id,
          s.proposalId,
          s.fromFacilityId,
          s.fromFacilityName,
          s.toFacilityId,
          s.toFacilityName,
          s.medicineId,
          s.medicineName,
          s.batchId,
          s.quantity,
          s.expiryDay,
          s.dispatchedDay,
          s.arrivalDay,
          s.delayedDays,
        );
      }
    }

    if (!prevState || state.scheduledOrders !== prevState.scheduledOrders) {
      db.exec('DELETE FROM scheduled_orders');
      const ins = db.prepare(
        'INSERT INTO scheduled_orders (id, recommendation_id, facility_id, facility_name, medicine_id, medicine_name, quantity, ordered_day, arrival_day, estimated_cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const o of state.scheduledOrders) {
        ins.run(
          o.id,
          o.recommendationId,
          o.facilityId,
          o.facilityName,
          o.medicineId,
          o.medicineName,
          o.quantity,
          o.orderedDay,
          o.arrivalDay,
          o.estimatedCost,
        );
      }
    }

    if (!prevState || state.rejectedPairs !== prevState.rejectedPairs) {
      db.exec('DELETE FROM rejected_pairs');
      const ins = db.prepare('INSERT OR IGNORE INTO rejected_pairs (pair_key) VALUES (?)');
      for (const p of state.rejectedPairs) {
        ins.run(p);
      }
    }

    if (!prevState || state.users !== prevState.users) {
      db.exec('DELETE FROM users');
      const insertUser = db.prepare(
        'INSERT INTO users (id, email, name, role, password_hash, facility_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
      for (const u of state.users) {
        insertUser.run(
          u.id,
          u.email,
          u.name,
          u.role,
          u.passwordHash,
          u.facilityId ?? null,
          u.status ?? 'ACTIVE',
        );
      }
    }

    if (!prevState || state.auditLog !== prevState.auditLog) {
      if (state.auditLog.length === 0) {
        db.exec('DELETE FROM audit_log');
      } else {
        const prevTopId = prevState?.auditLog[0]?.id;
        const newEntries: AuditLogEntry[] = [];
        for (const entry of state.auditLog) {
          if (entry.id === prevTopId) break;
          newEntries.push(entry);
        }
        if (newEntries.length > 0) {
          const maxRow = db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM audit_log').get();
          let seq = typeof maxRow?.m === 'number' ? maxRow.m : 0;
          const insertAudit = db.prepare(
            'INSERT OR IGNORE INTO audit_log (id, seq, sim_day, timestamp_iso, actor_name, actor_role, action, target_id, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          );
          for (let i = newEntries.length - 1; i >= 0; i -= 1) {
            const entry = newEntries[i];
            if (!entry) continue;
            seq += 1;
            insertAudit.run(
              entry.id,
              seq,
              entry.simDay,
              entry.timestampIso,
              entry.actorName,
              entry.actorRole,
              entry.action,
              entry.targetId,
              entry.summary,
            );
          }
        }
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function backfillLegacyJsonState(db: DatabaseSyncType): void {
  const appStateExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='app_state'")
    .get();
  if (!appStateExists) return;
  const row = db.prepare('SELECT * FROM app_state WHERE id = 1').get();
  if (!row || !row.dataset_json || String(row.dataset_json).trim() === '') return;

  const facCount = db.prepare('SELECT COUNT(*) AS c FROM facilities').get();
  if (typeof facCount?.c === 'number' && facCount.c > 0) return;

  const dataset = JSON.parse(String(row.dataset_json)) as NetworkDataset;
  const inTransit = row.in_transit_json
    ? (JSON.parse(String(row.in_transit_json)) as InTransitShipment[])
    : [];
  const rejectedPairs = row.rejected_pairs_json
    ? (JSON.parse(String(row.rejected_pairs_json)) as string[])
    : [];
  const scheduledOrders = row.scheduled_orders_json
    ? (JSON.parse(String(row.scheduled_orders_json)) as ScheduledPurchaseOrder[])
    : [];

  for (const f of dataset.facilities) {
    db.prepare(
      'INSERT OR IGNORE INTO facilities (id, name, type, region, max_storage_units, cold_chain_enabled) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(f.id, f.name, f.type, f.region, f.maxStorageUnits, f.coldChainEnabled ? 1 : 0);
  }
  for (const m of dataset.medicines) {
    db.prepare(
      'INSERT OR IGNORE INTO medicines (id, name, category, unit, unit_cost, criticality, requires_cold_chain, supplier_lead_time_days, min_order_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      m.id,
      m.name,
      m.category,
      m.unit,
      m.unitCost,
      m.criticality,
      m.requiresColdChain ? 1 : 0,
      m.supplierLeadTimeDays,
      m.minOrderQty,
    );
  }
  for (const b of dataset.batches) {
    db.prepare(
      'INSERT OR IGNORE INTO batches (id, facility_id, medicine_id, quantity, expiry_day, received_day) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(b.id, b.facilityId, b.medicineId, b.quantity, b.expiryDay, b.receivedDay);
  }
  for (const c of dataset.consumption) {
    db.prepare(
      'INSERT OR IGNORE INTO consumption_history (facility_id, medicine_id, daily_history_json, last_dispense_day) VALUES (?, ?, ?, ?)',
    ).run(c.facilityId, c.medicineId, JSON.stringify(c.dailyHistory), c.lastDispenseDay ?? null);
  }
  for (const r of dataset.routes) {
    db.prepare(
      'INSERT OR IGNORE INTO transport_routes (from_facility_id, to_facility_id, distance_km, transit_days, max_transfer_units, cold_chain_capable, cost_per_unit, disrupted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      r.fromFacilityId,
      r.toFacilityId,
      r.distanceKm,
      r.transitDays,
      r.maxTransferUnits,
      r.coldChainCapable ? 1 : 0,
      r.costPerUnit,
      r.disrupted ? 1 : 0,
    );
  }
  for (const s of inTransit) {
    db.prepare(
      'INSERT OR IGNORE INTO in_transit_shipments (id, proposal_id, from_facility_id, from_facility_name, to_facility_id, to_facility_name, medicine_id, medicine_name, batch_id, quantity, expiry_day, dispatched_day, arrival_day, delayed_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      s.id,
      s.proposalId,
      s.fromFacilityId,
      s.fromFacilityName,
      s.toFacilityId,
      s.toFacilityName,
      s.medicineId,
      s.medicineName,
      s.batchId,
      s.quantity,
      s.expiryDay,
      s.dispatchedDay,
      s.arrivalDay,
      s.delayedDays,
    );
  }
  for (const o of scheduledOrders) {
    db.prepare(
      'INSERT OR IGNORE INTO scheduled_orders (id, recommendation_id, facility_id, facility_name, medicine_id, medicine_name, quantity, ordered_day, arrival_day, estimated_cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      o.id,
      o.recommendationId,
      o.facilityId,
      o.facilityName,
      o.medicineId,
      o.medicineName,
      o.quantity,
      o.orderedDay,
      o.arrivalDay,
      o.estimatedCost,
    );
  }
  for (const p of rejectedPairs) {
    db.prepare('INSERT OR IGNORE INTO rejected_pairs (pair_key) VALUES (?)').run(p);
  }
}

export function initStore(env: AppEnv): SyncStore {
  const filePath = path.resolve(env.DATA_FILE_PATH);
  const exists = fs.existsSync(filePath);

  if (!exists && !env.AUTO_SEED) {
    throw new Error(`Store database missing at ${filePath} and AUTO_SEED=false`);
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  const existingVersion = getDbVersion(db);
  if (existingVersion > CURRENT_SCHEMA_VERSION) {
    db.close();
    throw new Error(
      `Unsupported store schemaVersion ${existingVersion}; current is ${CURRENT_SCHEMA_VERSION}`,
    );
  }

  if (existingVersion < CURRENT_SCHEMA_VERSION) {
    if (exists && existingVersion > 0 && !env.AUTO_MIGRATE) {
      db.close();
      throw new Error(
        `Store schemaVersion ${existingVersion} requires migration to ${CURRENT_SCHEMA_VERSION} and AUTO_MIGRATE=false`,
      );
    }
    db.exec('BEGIN');
    try {
      db.exec(SCHEMA_DDL);
      for (const alterSql of [
        'ALTER TABLE users ADD COLUMN facility_id TEXT;',
        "ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE';",
        'ALTER TABLE app_state ADD COLUMN version INTEGER NOT NULL DEFAULT 1;',
        "ALTER TABLE app_state ADD COLUMN otp_tokens_json TEXT NOT NULL DEFAULT '{}';",
        'ALTER TABLE app_state ADD COLUMN anchor_date_iso TEXT;',
      ]) {
        try {
          db.exec(alterSql);
        } catch {
          // Column already exists on fresh or migrated tables
        }
      }
      backfillLegacyJsonState(db);
      db.prepare('INSERT OR REPLACE INTO _migrations (version, applied_at) VALUES (?, ?)').run(
        CURRENT_SCHEMA_VERSION,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.close();
      throw err;
    }
  }

  let state = readStateFromDb(db);
  if (!state) {
    if (!env.AUTO_SEED) {
      db.close();
      throw new Error(`Store database unseeded at ${filePath} and AUTO_SEED=false`);
    }
    state = createInitialSeedState(env);
    writeStateToDb(db, state, null);
  }

  return {
    getState: () => state!,
    setState: (next: StoreState) => {
      const prev = state;
      const versioned = { ...next, version: (prev?.version ?? 0) + 1 };
      writeStateToDb(db, versioned, prev);
      state = versioned;
    },
    mutateState: async <T>(
      fn: (current: StoreState) => { next: StoreState; result: T } | Promise<{ next: StoreState; result: T }>,
    ): Promise<T> => {
      const prev = state!;
      const { next, result } = await fn(prev);
      if (next !== prev) {
        const versioned = { ...next, version: (prev.version ?? 0) + 1 };
        writeStateToDb(db, versioned, prev);
        state = versioned;
      }
      return result;
    },
    close: () => db.close(),
  };
}
