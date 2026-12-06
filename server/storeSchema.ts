import type { AppEnv } from './env.js';
import { createSeededDemoUsers, type StoredUser } from './auth.js';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { createRegionalPreset } from '../src/data/regionalPreset.js';
import type {
  AuditLogEntry,
  InTransitShipment,
  NetworkDataset,
  ScheduledPurchaseOrder,
} from '../src/engine/types.js';

export const CURRENT_SCHEMA_VERSION = 8;

export interface OtpRecord {
  codeHash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt?: number;
}

export interface StoreState {
  schemaVersion: number;
  version?: number;
  scenarioId: 'classic-3-facility' | 'regional-6-facility';
  currentSimDay: number;
  seeded: boolean;
  users: StoredUser[];
  dataset: NetworkDataset;
  inTransit: InTransitShipment[];
  rejectedPairs: string[];
  scheduledOrders: ScheduledPurchaseOrder[];
  auditLog: AuditLogEntry[];
  otpTokens?: Record<string, OtpRecord>;
}

export interface Store {
  getState: () => StoreState | Promise<StoreState>;
  setState: (next: StoreState) => void | Promise<void>;
  mutateState?: <T>(
    fn: (current: StoreState) => { next: StoreState; result: T } | Promise<{ next: StoreState; result: T }>,
  ) => Promise<T>;
  close?: () => void;
}

export interface SyncStore extends Store {
  getState: () => StoreState;
  setState: (next: StoreState) => void;
}

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS _migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS app_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 1,
  scenario_id TEXT NOT NULL,
  current_sim_day INTEGER NOT NULL,
  seeded INTEGER NOT NULL,
  dataset_json TEXT NOT NULL,
  in_transit_json TEXT NOT NULL,
  rejected_pairs_json TEXT NOT NULL,
  scheduled_orders_json TEXT NOT NULL,
  otp_tokens_json TEXT NOT NULL DEFAULT '{}'
)`,
  `CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  facility_id TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE'
)`,
  `CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  sim_day INTEGER NOT NULL,
  timestamp_iso TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL
)`,
] as const;

export const SCHEMA_DDL = SCHEMA_STATEMENTS.map((s) => `${s};`).join('\n\n');

export function createInitialSeedState(env: AppEnv): StoreState {
  const baseDataset =
    env.DEFAULT_SCENARIO === 'regional-6-facility'
      ? createRegionalPreset()
      : createClassicPreset();
  const dataset = {
    ...baseDataset,
    anchorDateIso: baseDataset.anchorDateIso ?? new Date().toISOString().slice(0, 10),
  };
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    version: 1,
    scenarioId: env.DEFAULT_SCENARIO,
    currentSimDay: 0,
    seeded: true,
    users: env.AUTH_MODE === 'demo' ? createSeededDemoUsers() : [],
    dataset,
    inTransit: [],
    rejectedPairs: [],
    scheduledOrders: [],
    auditLog: [],
    otpTokens: {},
  };
}
