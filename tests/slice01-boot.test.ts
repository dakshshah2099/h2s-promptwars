import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
import { parseEnv } from '../server/env.js';
import { CURRENT_SCHEMA_VERSION, initStore } from '../server/store.js';
import { createApp } from '../server/app.js';

const tempDirs: string[] = [];

function makeTempStorePath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-s01-'));
  tempDirs.push(dir);
  return path.join(dir, 'medpulse.db');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Slice 01: Env validation, SQLite migrations, and health endpoint', () => {
  it('parses minimal defaults cleanly and rejects invalid PORT or AUTH_MODE', () => {
    const env = parseEnv({});
    expect(env.PORT).toBe(3001);
    expect(env.AUTO_MIGRATE).toBe(true);
    expect(env.AUTO_SEED).toBe(true);
    expect(env.AUTH_MODE).toBe('demo');
    expect(env.DEFAULT_SCENARIO).toBe('classic-3-facility');
    expect(env.DATA_FILE_PATH).toBe('./data/medpulse.db');

    expect(() => parseEnv({ PORT: '99999' })).toThrow();
    expect(() => parseEnv({ AUTH_MODE: 'invalid' })).toThrow();
  });

  it('auto-seeds SQLite DB when missing and AUTO_SEED=true, fails fast when AUTO_SEED=false', () => {
    const missingPath = makeTempStorePath();
    expect(() => initStore(parseEnv({ DATA_FILE_PATH: missingPath, AUTO_SEED: 'false' }))).toThrow(
      /AUTO_SEED=false/,
    );

    const seededEnv = parseEnv({
      DATA_FILE_PATH: missingPath,
      AUTO_SEED: 'true',
      DEFAULT_SCENARIO: 'regional-6-facility',
    });
    const store = initStore(seededEnv);
    expect(store.getState().schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(store.getState().scenarioId).toBe('regional-6-facility');
    expect(fs.existsSync(missingPath)).toBe(true);
    store.close?.();
  });

  it('migrates older SQLite schema versions when AUTO_MIGRATE=true and fails fast when AUTO_MIGRATE=false', () => {
    const filePath = makeTempStorePath();
    const oldDb = new DatabaseSync(filePath);
    oldDb.exec('CREATE TABLE _migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);');
    oldDb
      .prepare('INSERT INTO _migrations (version, applied_at) VALUES (?, ?)')
      .run(1, new Date().toISOString());
    oldDb.close();

    expect(() => initStore(parseEnv({ DATA_FILE_PATH: filePath, AUTO_MIGRATE: 'false' }))).toThrow(
      /AUTO_MIGRATE=false/,
    );

    const store = initStore(parseEnv({ DATA_FILE_PATH: filePath, AUTO_MIGRATE: 'true' }));
    expect(store.getState().schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    store.close?.();
  });

  it('serves /api/health with schemaVersion, authMode, and currentSimDay', async () => {
    const filePath = makeTempStorePath();
    const env = parseEnv({ DATA_FILE_PATH: filePath });
    const store = initStore(env);
    const app = createApp(env, store);

    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      status: 'ok',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      authMode: 'demo',
      scenarioId: 'classic-3-facility',
      currentSimDay: 0,
    });
    store.close?.();
  });
});
