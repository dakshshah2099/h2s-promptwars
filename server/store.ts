import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
import type { AppEnv } from './env.js';
import { createSeededDemoUsers, type StoredUser } from './auth.js';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { createRegionalPreset } from '../src/data/regionalPreset.js';
import type {
  AuditLogEntry,
  InTransitShipment,
  NetworkDataset,
  OperatorRole,
  ScheduledPurchaseOrder,
} from '../src/engine/types.js';

export const CURRENT_SCHEMA_VERSION = 5;

export interface StoreState {
  schemaVersion: number;
  scenarioId: 'classic-3-facility' | 'regional-6-facility';
  currentSimDay: number;
  seeded: boolean;
  users: StoredUser[];
  dataset: NetworkDataset;
  inTransit: InTransitShipment[];
  rejectedPairs: string[];
  scheduledOrders: ScheduledPurchaseOrder[];
  auditLog: AuditLogEntry[];
}

export interface Store {
  getState: () => StoreState;
  setState: (next: StoreState) => void;
  close?: () => void;
}

const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS _migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  scenario_id TEXT NOT NULL,
  current_sim_day INTEGER NOT NULL,
  seeded INTEGER NOT NULL,
  dataset_json TEXT NOT NULL,
  in_transit_json TEXT NOT NULL,
  rejected_pairs_json TEXT NOT NULL,
  scheduled_orders_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  sim_day INTEGER NOT NULL,
  timestamp_iso TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL
);
`;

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
    .prepare('SELECT id, email, name, role, password_hash FROM users')
    .all()
    .map((u) => ({
      id: String(u.id),
      email: String(u.email),
      name: String(u.name),
      role: String(u.role) as OperatorRole,
      passwordHash: String(u.password_hash),
    }));

  const auditLog = db
    .prepare('SELECT * FROM audit_log ORDER BY seq ASC')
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
  };
}

function writeStateToDb(db: DatabaseSyncType, state: StoreState): void {
  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO app_state (
        id, scenario_id, current_sim_day, seeded,
        dataset_json, in_transit_json, rejected_pairs_json, scheduled_orders_json
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        scenario_id = excluded.scenario_id,
        current_sim_day = excluded.current_sim_day,
        seeded = excluded.seeded,
        dataset_json = excluded.dataset_json,
        in_transit_json = excluded.in_transit_json,
        rejected_pairs_json = excluded.rejected_pairs_json,
        scheduled_orders_json = excluded.scheduled_orders_json`,
    ).run(
      state.scenarioId,
      state.currentSimDay,
      state.seeded ? 1 : 0,
      JSON.stringify(state.dataset),
      JSON.stringify(state.inTransit),
      JSON.stringify(state.rejectedPairs),
      JSON.stringify(state.scheduledOrders),
    );

    db.exec('DELETE FROM users');
    const insertUser = db.prepare(
      'INSERT INTO users (id, email, name, role, password_hash) VALUES (?, ?, ?, ?, ?)',
    );
    for (const u of state.users) {
      insertUser.run(u.id, u.email, u.name, u.role, u.passwordHash);
    }

    db.exec('DELETE FROM audit_log');
    const insertAudit = db.prepare(
      'INSERT INTO audit_log (id, seq, sim_day, timestamp_iso, actor_name, actor_role, action, target_id, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    state.auditLog.forEach((entry, idx) => {
      insertAudit.run(
        entry.id,
        idx,
        entry.simDay,
        entry.timestampIso,
        entry.actorName,
        entry.actorRole,
        entry.action,
        entry.targetId,
        entry.summary,
      );
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function initStore(env: AppEnv): Store {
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
    const dataset =
      env.DEFAULT_SCENARIO === 'regional-6-facility'
        ? createRegionalPreset()
        : createClassicPreset();
    state = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      scenarioId: env.DEFAULT_SCENARIO,
      currentSimDay: 0,
      seeded: true,
      users: env.AUTH_MODE === 'demo' ? createSeededDemoUsers() : [],
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: [],
    };
    writeStateToDb(db, state);
  }

  return {
    getState: () => state!,
    setState: (next: StoreState) => {
      state = next;
      writeStateToDb(db, state);
    },
    close: () => db.close(),
  };
}
