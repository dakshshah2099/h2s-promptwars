import type { AppEnv } from './env.js';
import {
  CURRENT_SCHEMA_VERSION,
  SCHEMA_STATEMENTS,
  createInitialSeedState,
  type Store,
  type StoreState,
} from './storeSchema.js';
import type { StoredUser, UserStatus } from './auth.js';
import type {
  AuditLogEntry,
  Batch,
  ConsumptionRecord,
  Facility,
  FacilityType,
  InTransitShipment,
  Medicine,
  MedicineCriticality,
  OperatorRole,
  ScheduledPurchaseOrder,
  TransportRoute,
} from '../src/engine/types.js';

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

async function getDbVersion(db: D1Database): Promise<number> {
  const tableExists = await db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'")
    .first<{ name: string }>();
  if (!tableExists) return 0;
  const row = await db.prepare('SELECT MAX(version) AS v FROM _migrations').first<{ v: number | null }>();
  return typeof row?.v === 'number' ? row.v : 0;
}

async function readStateFromD1(db: D1Database, schemaVersion: number): Promise<StoreState | null> {
  const row = await db.prepare('SELECT * FROM app_state WHERE id = 1').first<Record<string, unknown>>();
  if (!row) return null;

  const [
    usersRes,
    auditRes,
    facRes,
    medRes,
    batchRes,
    consRes,
    routeRes,
    transitRes,
    orderRes,
    rejRes,
  ] = await Promise.all([
    db.prepare('SELECT id, email, name, role, password_hash, facility_id, status FROM users').all<Record<string, unknown>>(),
    db.prepare('SELECT id, sim_day, timestamp_iso, actor_name, actor_role, action, target_id, summary FROM audit_log ORDER BY seq DESC LIMIT 250').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM facilities').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM medicines').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM batches').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM consumption_history').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM transport_routes').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM in_transit_shipments').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM scheduled_orders').all<Record<string, unknown>>(),
    db.prepare('SELECT pair_key FROM rejected_pairs').all<Record<string, unknown>>(),
  ]);

  const users: StoredUser[] = usersRes.results.map((u) => ({
    id: String(u.id),
    email: String(u.email),
    name: String(u.name),
    role: String(u.role) as OperatorRole,
    passwordHash: String(u.password_hash),
    ...(u.facility_id ? { facilityId: String(u.facility_id) } : {}),
    status: (u.status ? String(u.status) : 'ACTIVE') as UserStatus,
  }));

  const auditLog: AuditLogEntry[] = auditRes.results.map((a) => ({
    id: String(a.id),
    simDay: Number(a.sim_day),
    timestampIso: String(a.timestamp_iso),
    actorName: String(a.actor_name),
    actorRole: String(a.actor_role) as OperatorRole,
    action: String(a.action) as AuditLogEntry['action'],
    targetId: String(a.target_id),
    summary: String(a.summary),
  }));

  const facilities: Facility[] = facRes.results.map((f) => ({
    id: String(f.id),
    name: String(f.name),
    type: String(f.type) as FacilityType,
    region: String(f.region),
    maxStorageUnits: Number(f.max_storage_units),
    coldChainEnabled: Number(f.cold_chain_enabled) === 1,
  }));

  const medicines: Medicine[] = medRes.results.map((m) => ({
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

  const batches: Batch[] = batchRes.results.map((b) => ({
    id: String(b.id),
    facilityId: String(b.facility_id),
    medicineId: String(b.medicine_id),
    quantity: Number(b.quantity),
    expiryDay: Number(b.expiry_day),
    receivedDay: Number(b.received_day),
  }));

  const consumption: ConsumptionRecord[] = consRes.results.map((c) => ({
    facilityId: String(c.facility_id),
    medicineId: String(c.medicine_id),
    dailyHistory: JSON.parse(String(c.daily_history_json)) as number[],
    ...(c.last_dispense_day !== null && c.last_dispense_day !== undefined
      ? { lastDispenseDay: Number(c.last_dispense_day) }
      : {}),
  }));

  const routes: TransportRoute[] = routeRes.results.map((r) => ({
    fromFacilityId: String(r.from_facility_id),
    toFacilityId: String(r.to_facility_id),
    distanceKm: Number(r.distance_km),
    transitDays: Number(r.transit_days),
    maxTransferUnits: Number(r.max_transfer_units),
    coldChainCapable: Number(r.cold_chain_capable) === 1,
    costPerUnit: Number(r.cost_per_unit),
    ...(Number(r.disrupted) === 1 ? { disrupted: true } : {}),
  }));

  const inTransit: InTransitShipment[] = transitRes.results.map((s) => ({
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

  const scheduledOrders: ScheduledPurchaseOrder[] = orderRes.results.map((o) => ({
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

  const rejectedPairs = rejRes.results.map((r) => String(r.pair_key));
  const scenarioId =
    String(row.scenario_id) === 'regional-6-facility'
      ? 'regional-6-facility'
      : 'classic-3-facility';
  const currentSimDay = Number(row.current_sim_day);

  return {
    schemaVersion,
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

async function writeStateToD1(
  db: D1Database,
  state: StoreState,
  prevState: StoreState | null,
): Promise<boolean> {
  const expectedVersion = prevState?.version ?? state.version ?? 1;
  const nextVersion = expectedVersion + 1;
  const appStateStmt = prevState
    ? db
        .prepare(
          `UPDATE app_state SET
            version = ?,
            scenario_id = ?,
            current_sim_day = ?,
            anchor_date_iso = ?,
            seeded = ?,
            otp_tokens_json = ?
          WHERE id = 1 AND version = ?`,
        )
        .bind(
          nextVersion,
          state.scenarioId,
          state.currentSimDay,
          state.dataset.anchorDateIso ?? null,
          state.seeded ? 1 : 0,
          JSON.stringify(state.otpTokens ?? {}),
          expectedVersion,
        )
    : db
        .prepare(
          `INSERT OR REPLACE INTO app_state (
            id, version, scenario_id, current_sim_day, anchor_date_iso, seeded, otp_tokens_json
          ) VALUES (1, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          nextVersion,
          state.scenarioId,
          state.currentSimDay,
          state.dataset.anchorDateIso ?? null,
          state.seeded ? 1 : 0,
          JSON.stringify(state.otpTokens ?? {}),
        );

  const stmts: D1PreparedStatement[] = [appStateStmt];

  if (!prevState || state.dataset.facilities !== prevState.dataset.facilities) {
    stmts.push(
      db.prepare('DELETE FROM facilities'),
      ...state.dataset.facilities.map((f) =>
        db
          .prepare(
            'INSERT INTO facilities (id, name, type, region, max_storage_units, cold_chain_enabled) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .bind(f.id, f.name, f.type, f.region, f.maxStorageUnits, f.coldChainEnabled ? 1 : 0),
      ),
    );
  }

  if (!prevState || state.dataset.medicines !== prevState.dataset.medicines) {
    stmts.push(
      db.prepare('DELETE FROM medicines'),
      ...state.dataset.medicines.map((m) =>
        db
          .prepare(
            'INSERT INTO medicines (id, name, category, unit, unit_cost, criticality, requires_cold_chain, supplier_lead_time_days, min_order_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            m.id,
            m.name,
            m.category,
            m.unit,
            m.unitCost,
            m.criticality,
            m.requiresColdChain ? 1 : 0,
            m.supplierLeadTimeDays,
            m.minOrderQty,
          ),
      ),
    );
  }

  if (!prevState || state.dataset.batches !== prevState.dataset.batches) {
    stmts.push(
      db.prepare('DELETE FROM batches'),
      ...state.dataset.batches.map((b) =>
        db
          .prepare(
            'INSERT INTO batches (id, facility_id, medicine_id, quantity, expiry_day, received_day) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .bind(b.id, b.facilityId, b.medicineId, b.quantity, b.expiryDay, b.receivedDay),
      ),
    );
  }

  if (!prevState || state.dataset.consumption !== prevState.dataset.consumption) {
    stmts.push(
      db.prepare('DELETE FROM consumption_history'),
      ...state.dataset.consumption.map((c) =>
        db
          .prepare(
            'INSERT INTO consumption_history (facility_id, medicine_id, daily_history_json, last_dispense_day) VALUES (?, ?, ?, ?)',
          )
          .bind(
            c.facilityId,
            c.medicineId,
            JSON.stringify(c.dailyHistory),
            c.lastDispenseDay ?? null,
          ),
      ),
    );
  }

  if (!prevState || state.dataset.routes !== prevState.dataset.routes) {
    stmts.push(
      db.prepare('DELETE FROM transport_routes'),
      ...state.dataset.routes.map((r) =>
        db
          .prepare(
            'INSERT INTO transport_routes (from_facility_id, to_facility_id, distance_km, transit_days, max_transfer_units, cold_chain_capable, cost_per_unit, disrupted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            r.fromFacilityId,
            r.toFacilityId,
            r.distanceKm,
            r.transitDays,
            r.maxTransferUnits,
            r.coldChainCapable ? 1 : 0,
            r.costPerUnit,
            r.disrupted ? 1 : 0,
          ),
      ),
    );
  }

  if (!prevState || state.inTransit !== prevState.inTransit) {
    stmts.push(
      db.prepare('DELETE FROM in_transit_shipments'),
      ...state.inTransit.map((s) =>
        db
          .prepare(
            'INSERT INTO in_transit_shipments (id, proposal_id, from_facility_id, from_facility_name, to_facility_id, to_facility_name, medicine_id, medicine_name, batch_id, quantity, expiry_day, dispatched_day, arrival_day, delayed_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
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
          ),
      ),
    );
  }

  if (!prevState || state.scheduledOrders !== prevState.scheduledOrders) {
    stmts.push(
      db.prepare('DELETE FROM scheduled_orders'),
      ...state.scheduledOrders.map((o) =>
        db
          .prepare(
            'INSERT INTO scheduled_orders (id, recommendation_id, facility_id, facility_name, medicine_id, medicine_name, quantity, ordered_day, arrival_day, estimated_cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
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
          ),
      ),
    );
  }

  if (!prevState || state.rejectedPairs !== prevState.rejectedPairs) {
    stmts.push(
      db.prepare('DELETE FROM rejected_pairs'),
      ...state.rejectedPairs.map((p) =>
        db.prepare('INSERT OR IGNORE INTO rejected_pairs (pair_key) VALUES (?)').bind(p),
      ),
    );
  }

  if (!prevState || state.users !== prevState.users) {
    stmts.push(
      db.prepare('DELETE FROM users'),
      ...state.users.map((u) =>
        db
          .prepare(
            'INSERT INTO users (id, email, name, role, password_hash, facility_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            u.id,
            u.email,
            u.name,
            u.role,
            u.passwordHash,
            u.facilityId ?? null,
            u.status ?? 'ACTIVE',
          ),
      ),
    );
  }

  if (!prevState || state.auditLog !== prevState.auditLog) {
    if (state.auditLog.length === 0) {
      stmts.push(db.prepare('DELETE FROM audit_log'));
    } else {
      const prevTopId = prevState?.auditLog[0]?.id;
      const newEntries: AuditLogEntry[] = [];
      for (const entry of state.auditLog) {
        if (entry.id === prevTopId) break;
        newEntries.push(entry);
      }
      if (newEntries.length > 0) {
        const maxRow = await db
          .prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM audit_log')
          .first<{ m: number | null }>();
        let seq = typeof maxRow?.m === 'number' ? maxRow.m : 0;
        for (let i = newEntries.length - 1; i >= 0; i -= 1) {
          const entry = newEntries[i];
          if (!entry) continue;
          seq += 1;
          stmts.push(
            db
              .prepare(
                'INSERT OR IGNORE INTO audit_log (id, seq, sim_day, timestamp_iso, actor_name, actor_role, action, target_id, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
              )
              .bind(
                entry.id,
                seq,
                entry.simDay,
                entry.timestampIso,
                entry.actorName,
                entry.actorRole,
                entry.action,
                entry.targetId,
                entry.summary,
              ),
          );
        }
      }
    }
  }

  const results = (await db.batch(stmts)) as Array<{ meta?: { changes?: number } } | undefined>;
  if (prevState && results[0]?.meta?.changes === 0) {
    return false;
  }
  return true;
}

export function createD1Store(db: D1Database, env: AppEnv): Store {
  let initPromise: Promise<void> | null = null;
  let cachedSchemaVersion = CURRENT_SCHEMA_VERSION;

  async function ensureInitialized(): Promise<void> {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const existingVersion = await getDbVersion(db);
      if (existingVersion > CURRENT_SCHEMA_VERSION) {
        throw new Error(
          `Unsupported store schemaVersion ${existingVersion}; current is ${CURRENT_SCHEMA_VERSION}`,
        );
      }

      if (existingVersion < CURRENT_SCHEMA_VERSION) {
        if (existingVersion > 0 && !env.AUTO_MIGRATE) {
          throw new Error(
            `Store schemaVersion ${existingVersion} requires migration to ${CURRENT_SCHEMA_VERSION} and AUTO_MIGRATE=false`,
          );
        }
        await db.batch([
          ...SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)),
          db
            .prepare('INSERT OR REPLACE INTO _migrations (version, applied_at) VALUES (?, ?)')
            .bind(CURRENT_SCHEMA_VERSION, new Date().toISOString()),
        ]);
        for (const alterSql of [
          'ALTER TABLE users ADD COLUMN facility_id TEXT',
          "ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE'",
          'ALTER TABLE app_state ADD COLUMN version INTEGER NOT NULL DEFAULT 1',
          "ALTER TABLE app_state ADD COLUMN otp_tokens_json TEXT NOT NULL DEFAULT '{}'",
          'ALTER TABLE app_state ADD COLUMN anchor_date_iso TEXT',
        ]) {
          try {
            await db.prepare(alterSql).run();
          } catch {
            // Column already exists
          }
        }
        cachedSchemaVersion = CURRENT_SCHEMA_VERSION;
      } else {
        cachedSchemaVersion = existingVersion;
      }

      const existing = await readStateFromD1(db, cachedSchemaVersion);
      if (!existing) {
        if (!env.AUTO_SEED) {
          throw new Error(`D1 store unseeded and AUTO_SEED=false`);
        }
        await writeStateToD1(db, createInitialSeedState(env), null);
      }
    })();

    try {
      await initPromise;
    } catch (err) {
      initPromise = null;
      throw err;
    }
  }

  return {
    async getState(): Promise<StoreState> {
      await ensureInitialized();
      const state = await readStateFromD1(db, cachedSchemaVersion);
      if (!state) {
        throw new Error('D1 store state missing after initialization');
      }
      return state;
    },
    async setState(next: StoreState): Promise<void> {
      await ensureInitialized();
      await writeStateToD1(db, next, null);
    },
    async mutateState<T>(
      fn: (current: StoreState) => { next: StoreState; result: T } | Promise<{ next: StoreState; result: T }>,
    ): Promise<T> {
      await ensureInitialized();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const current = await readStateFromD1(db, cachedSchemaVersion);
        if (!current) {
          throw new Error('D1 store state missing after initialization');
        }
        const { next, result } = await fn(current);
        if (next === current) return result;
        const committed = await writeStateToD1(db, next, current);
        if (committed) return result;
      }
      throw new Error('Concurrent state modification conflict');
    },
  };
}
