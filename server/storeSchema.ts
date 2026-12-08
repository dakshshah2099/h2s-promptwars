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

export const CURRENT_SCHEMA_VERSION = 9;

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
  anchor_date_iso TEXT,
  seeded INTEGER NOT NULL,
  dataset_json TEXT NOT NULL DEFAULT '',
  in_transit_json TEXT NOT NULL DEFAULT '[]',
  rejected_pairs_json TEXT NOT NULL DEFAULT '[]',
  scheduled_orders_json TEXT NOT NULL DEFAULT '[]',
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
  `CREATE TABLE IF NOT EXISTS facilities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  region TEXT NOT NULL,
  max_storage_units INTEGER NOT NULL,
  cold_chain_enabled INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS medicines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  unit_cost REAL NOT NULL,
  criticality TEXT NOT NULL,
  requires_cold_chain INTEGER NOT NULL,
  supplier_lead_time_days INTEGER NOT NULL,
  min_order_qty INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS batches (
  id TEXT NOT NULL,
  facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL,
  expiry_day INTEGER NOT NULL,
  received_day INTEGER NOT NULL,
  PRIMARY KEY (id, facility_id, medicine_id)
)`,
  `CREATE INDEX IF NOT EXISTS idx_batches_fac_med ON batches(facility_id, medicine_id)`,
  `CREATE TABLE IF NOT EXISTS consumption_history (
  facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  daily_history_json TEXT NOT NULL,
  last_dispense_day INTEGER,
  PRIMARY KEY (facility_id, medicine_id)
)`,
  `CREATE TABLE IF NOT EXISTS transport_routes (
  from_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  to_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  distance_km REAL NOT NULL,
  transit_days INTEGER NOT NULL,
  max_transfer_units INTEGER NOT NULL,
  cold_chain_capable INTEGER NOT NULL,
  cost_per_unit REAL NOT NULL,
  disrupted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (from_facility_id, to_facility_id)
)`,
  `CREATE TABLE IF NOT EXISTS in_transit_shipments (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL,
  from_facility_id TEXT NOT NULL,
  from_facility_name TEXT NOT NULL,
  to_facility_id TEXT NOT NULL,
  to_facility_name TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  medicine_name TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  expiry_day INTEGER NOT NULL,
  dispatched_day INTEGER NOT NULL,
  arrival_day INTEGER NOT NULL,
  delayed_days INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE IF NOT EXISTS scheduled_orders (
  id TEXT PRIMARY KEY,
  recommendation_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  facility_name TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  medicine_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  ordered_day INTEGER NOT NULL,
  arrival_day INTEGER NOT NULL,
  estimated_cost REAL NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS rejected_pairs (
  pair_key TEXT PRIMARY KEY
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
