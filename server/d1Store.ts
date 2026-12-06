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
  InTransitShipment,
  NetworkDataset,
  OperatorRole,
  ScheduledPurchaseOrder,
} from '../src/engine/types.js';

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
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

async function readStateFromD1(db: D1Database): Promise<StoreState | null> {
  const row = await db.prepare('SELECT * FROM app_state WHERE id = 1').first<Record<string, unknown>>();
  if (!row) return null;

  const usersResult = await db
    .prepare('SELECT id, email, name, role, password_hash, facility_id, status FROM users')
    .all<Record<string, unknown>>();
  const users: StoredUser[] = usersResult.results.map((u) => ({
    id: String(u.id),
    email: String(u.email),
    name: String(u.name),
    role: String(u.role) as OperatorRole,
    passwordHash: String(u.password_hash),
    ...(u.facility_id ? { facilityId: String(u.facility_id) } : {}),
    status: (u.status ? String(u.status) : 'ACTIVE') as UserStatus,
  }));

  const auditResult = await db
    .prepare(
      'SELECT id, sim_day, timestamp_iso, actor_name, actor_role, action, target_id, summary FROM audit_log ORDER BY seq ASC',
    )
    .all<Record<string, unknown>>();
  const auditLog: AuditLogEntry[] = auditResult.results.map((a) => ({
    id: String(a.id),
    simDay: Number(a.sim_day),
    timestampIso: String(a.timestamp_iso),
    actorName: String(a.actor_name),
    actorRole: String(a.actor_role) as OperatorRole,
    action: String(a.action) as AuditLogEntry['action'],
    targetId: String(a.target_id),
    summary: String(a.summary),
  }));

  return {
    schemaVersion: await getDbVersion(db),
    scenarioId: String(row.scenario_id) as StoreState['scenarioId'],
    currentSimDay: Number(row.current_sim_day),
    seeded: Number(row.seeded) === 1,
    users,
    dataset: JSON.parse(String(row.dataset_json)) as NetworkDataset,
    inTransit: JSON.parse(String(row.in_transit_json)) as InTransitShipment[],
    rejectedPairs: JSON.parse(String(row.rejected_pairs_json)) as string[],
    scheduledOrders: JSON.parse(String(row.scheduled_orders_json)) as ScheduledPurchaseOrder[],
    auditLog,
  };
}

async function writeStateToD1(db: D1Database, state: StoreState): Promise<void> {
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT OR REPLACE INTO app_state (
          id, scenario_id, current_sim_day, seeded,
          dataset_json, in_transit_json, rejected_pairs_json, scheduled_orders_json
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        state.scenarioId,
        state.currentSimDay,
        state.seeded ? 1 : 0,
        JSON.stringify(state.dataset),
        JSON.stringify(state.inTransit),
        JSON.stringify(state.rejectedPairs),
        JSON.stringify(state.scheduledOrders),
      ),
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
    db.prepare('DELETE FROM audit_log'),
    ...state.auditLog.map((entry, idx) =>
      db
        .prepare(
          'INSERT INTO audit_log (id, seq, sim_day, timestamp_iso, actor_name, actor_role, action, target_id, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(
          entry.id,
          idx,
          entry.simDay,
          entry.timestampIso,
          entry.actorName,
          entry.actorRole,
          entry.action,
          entry.targetId,
          entry.summary,
        ),
    ),
  ];

  await db.batch(stmts);
}

export function createD1Store(db: D1Database, env: AppEnv): Store {
  let initPromise: Promise<void> | null = null;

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
        try {
          await db.prepare('ALTER TABLE users ADD COLUMN facility_id TEXT').run();
        } catch {
          // Column already exists
        }
        try {
          await db.prepare("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE'").run();
        } catch {
          // Column already exists
        }
      }

      const existing = await readStateFromD1(db);
      if (!existing) {
        if (!env.AUTO_SEED) {
          throw new Error(`D1 store unseeded and AUTO_SEED=false`);
        }
        await writeStateToD1(db, createInitialSeedState(env));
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
      const state = await readStateFromD1(db);
      if (!state) {
        throw new Error('D1 store state missing after initialization');
      }
      return state;
    },
    async setState(next: StoreState): Promise<void> {
      await ensureInitialized();
      await writeStateToD1(db, next);
    },
  };
}
