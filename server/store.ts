import fs from 'node:fs';
import path from 'node:path';
import type { AppEnv } from './env.js';

export const CURRENT_SCHEMA_VERSION = 1;

export interface StoreState {
  schemaVersion: number;
  scenarioId: 'classic-3-facility' | 'regional-6-facility';
  currentSimDay: number;
  seeded: boolean;
}

export interface Store {
  getState: () => StoreState;
  setState: (next: StoreState) => void;
}

function migrateToLatest(raw: Record<string, unknown>): StoreState {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported store schemaVersion ${version}; current is ${CURRENT_SCHEMA_VERSION}`,
    );
  }
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    scenarioId:
      raw.scenarioId === 'regional-6-facility' ? 'regional-6-facility' : 'classic-3-facility',
    currentSimDay: typeof raw.currentSimDay === 'number' ? raw.currentSimDay : 0,
    seeded: typeof raw.seeded === 'boolean' ? raw.seeded : true,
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
    state = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      scenarioId: env.DEFAULT_SCENARIO,
      currentSimDay: 0,
      seeded: true,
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
      state = migrateToLatest(raw);
      writeAtomic(filePath, state);
    } else {
      state = migrateToLatest(raw);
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
