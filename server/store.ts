import fs from 'node:fs';
import path from 'node:path';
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
}

function migrateToLatest(raw: Record<string, unknown>, env: AppEnv): StoreState {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported store schemaVersion ${version}; current is ${CURRENT_SCHEMA_VERSION}`,
    );
  }
  const existingUsers = Array.isArray(raw.users) ? (raw.users as StoredUser[]) : [];
  const users =
    existingUsers.length > 0
      ? existingUsers
      : env.AUTH_MODE === 'demo'
        ? createSeededDemoUsers()
        : [];

  const scenarioId =
    raw.scenarioId === 'regional-6-facility' ? 'regional-6-facility' : 'classic-3-facility';
  const currentSimDay = typeof raw.currentSimDay === 'number' ? raw.currentSimDay : 0;
  const dataset =
    raw.dataset && typeof raw.dataset === 'object'
      ? (raw.dataset as NetworkDataset)
      : { ...createClassicPreset(), currentSimDay };

  const inTransit = Array.isArray(raw.inTransit) ? (raw.inTransit as InTransitShipment[]) : [];
  const rejectedPairs = Array.isArray(raw.rejectedPairs) ? (raw.rejectedPairs as string[]) : [];
  const scheduledOrders = Array.isArray(raw.scheduledOrders)
    ? (raw.scheduledOrders as ScheduledPurchaseOrder[])
    : [];
  const auditLog = Array.isArray(raw.auditLog) ? (raw.auditLog as AuditLogEntry[]) : [];

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    scenarioId,
    currentSimDay,
    seeded: typeof raw.seeded === 'boolean' ? raw.seeded : true,
    users,
    dataset,
    inTransit,
    rejectedPairs,
    scheduledOrders,
    auditLog,
  };
}

function writeAtomic(filePath: string, data: StoreState): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

export function initStore(env: AppEnv): Store {
  const filePath = path.resolve(env.DATA_FILE_PATH);
  let state: StoreState;

  if (!fs.existsSync(filePath)) {
    if (!env.AUTO_SEED) {
      throw new Error(`Store file missing at ${filePath} and AUTO_SEED=false`);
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
    writeAtomic(filePath, state);
  } else {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
    const existingVersion = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;

    if (existingVersion < CURRENT_SCHEMA_VERSION) {
      if (!env.AUTO_MIGRATE) {
        throw new Error(
          `Store schemaVersion ${existingVersion} requires migration to ${CURRENT_SCHEMA_VERSION} and AUTO_MIGRATE=false`,
        );
      }
      state = migrateToLatest(raw, env);
      writeAtomic(filePath, state);
    } else {
      state = migrateToLatest(raw, env);
    }
  }

  return {
    getState: () => state,
    setState: (next: StoreState) => {
      state = next;
      writeAtomic(filePath, state);
    },
  };
}
