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
  InTransitShipment,
  NetworkDataset,
  OperatorRole,
  ScheduledPurchaseOrder,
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

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    version: typeof row.version === 'number' ? row.version : 1,
    scenarioId:
      row.scenario_id === 'regional-6-facility' ? 'regional-6-facility' : 'classic-3-facility',
    currentSimDay: Number(row.current_sim_day),
    seeded: Number(row.seeded) === 1,
    users,
    dataset: JSON.parse(String(row.dataset_json)) as NetworkDataset,
    inTransit: JSON.parse(String(row.in_transit_json)) as InTransitShipment[],
    rejectedPairs: JSON.parse(String(row.rejected_pairs_json)) as string[],
    scheduledOrders: JSON.parse(String(row.scheduled_orders_json)) as ScheduledPurchaseOrder[],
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
        id, version, scenario_id, current_sim_day, seeded,
        dataset_json, in_transit_json, rejected_pairs_json, scheduled_orders_json, otp_tokens_json
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        version = excluded.version,
        scenario_id = excluded.scenario_id,
        current_sim_day = excluded.current_sim_day,
        seeded = excluded.seeded,
        dataset_json = excluded.dataset_json,
        in_transit_json = excluded.in_transit_json,
        rejected_pairs_json = excluded.rejected_pairs_json,
        scheduled_orders_json = excluded.scheduled_orders_json,
        otp_tokens_json = excluded.otp_tokens_json`,
    ).run(
      (state.version ?? prevState?.version ?? 0) + 1,
      state.scenarioId,
      state.currentSimDay,
      state.seeded ? 1 : 0,
      JSON.stringify(state.dataset),
      JSON.stringify(state.inTransit),
      JSON.stringify(state.rejectedPairs),
      JSON.stringify(state.scheduledOrders),
      JSON.stringify(state.otpTokens ?? {}),
    );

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
      try {
        db.exec('ALTER TABLE users ADD COLUMN facility_id TEXT;');
      } catch {
        // Column already exists on fresh or migrated tables
      }
      try {
        db.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE';");
      } catch {
        // Column already exists on fresh or migrated tables
      }
      try {
        db.exec('ALTER TABLE app_state ADD COLUMN version INTEGER NOT NULL DEFAULT 1;');
      } catch {
        // Column already exists on fresh or migrated tables
      }
      try {
        db.exec("ALTER TABLE app_state ADD COLUMN otp_tokens_json TEXT NOT NULL DEFAULT '{}';");
      } catch {
        // Column already exists on fresh or migrated tables
      }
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
