import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { createApp } from '../server/app.js';
import { ingestFromSqliteBuffer, isSafeDbConnectionUrl } from '../server/dbIngest.js';
import { parseEnv } from '../server/env.js';
import { FACILITY_SCHEMA_DDL } from '../server/facilitySchema.js';
import { CURRENT_SCHEMA_VERSION, initStore } from '../server/store.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

function makeTempDir(prefix = 'medpulse-db-ingest-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Relational DB Normalization & Ingestion', () => {
  it('migrates legacy v8 JSON app_state into normalized v9 relational tables', () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, 'legacy.db');
    const ds = createClassicPreset();

    const oldDb = new DatabaseSync(dbPath);
    oldDb.exec(`
      CREATE TABLE _migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
      CREATE TABLE app_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        scenario_id TEXT NOT NULL,
        current_sim_day INTEGER NOT NULL,
        seeded INTEGER NOT NULL,
        dataset_json TEXT NOT NULL,
        in_transit_json TEXT NOT NULL,
        rejected_pairs_json TEXT NOT NULL,
        scheduled_orders_json TEXT NOT NULL
      );
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        password_hash TEXT NOT NULL
      );
      CREATE TABLE audit_log (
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
    `);
    oldDb.prepare('INSERT INTO _migrations (version, applied_at) VALUES (8, ?)').run(new Date().toISOString());
    oldDb
      .prepare(
        'INSERT INTO app_state (id, scenario_id, current_sim_day, seeded, dataset_json, in_transit_json, rejected_pairs_json, scheduled_orders_json) VALUES (1, ?, 2, 1, ?, ?, ?, ?)',
      )
      .run(ds.scenarioId, JSON.stringify(ds), '[]', '[]', '[]');
    oldDb.close();

    const store = initStore(parseEnv({ DATA_FILE_PATH: dbPath, AUTO_MIGRATE: 'true' }));
    openStores.push(store);
    const state = store.getState();
    expect(state.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(state.dataset.facilities.length).toBe(ds.facilities.length);
    expect(state.dataset.batches.length).toBe(ds.batches.length);
    expect(state.dataset.routes.length).toBe(ds.routes.length);
  });

  it('ingests a relational SQLite .db buffer via POST /api/import/db with RBAC', async () => {
    const dir = makeTempDir();
    const sourceDbPath = path.join(dir, 'source.sqlite');
    const sourceDb = new DatabaseSync(sourceDbPath);
    sourceDb.exec(`
      CREATE TABLE facilities (id TEXT PRIMARY KEY, name TEXT, type TEXT, region TEXT, max_storage_units INTEGER, cold_chain_enabled INTEGER);
      CREATE TABLE medicines (id TEXT PRIMARY KEY, name TEXT, category TEXT, unit TEXT, unit_cost REAL, criticality TEXT, requires_cold_chain INTEGER, supplier_lead_time_days INTEGER, min_order_qty INTEGER);
      CREATE TABLE batches (id TEXT, facility_id TEXT, medicine_id TEXT, quantity INTEGER, expiry_day INTEGER, received_day INTEGER);
      CREATE TABLE consumption_history (facility_id TEXT, medicine_id TEXT, daily_history_json TEXT);
      INSERT INTO facilities VALUES ('fac-r1', 'Relational Hub', 'DEPOT', 'North', 1000, 1);
      INSERT INTO facilities VALUES ('fac-r2', 'Relational Clinic', 'CLINIC', 'South', 300, 0);
      INSERT INTO medicines VALUES ('med-r1', 'Amoxicillin 500mg', 'Antibiotic', 'boxes', 12.5, 'LIFE_SAVING', 0, 5, 20);
      INSERT INTO batches VALUES ('BAT-R1', 'fac-r1', 'med-r1', 250, 60, 0);
      INSERT INTO batches VALUES ('BAT-R2', 'fac-r2', 'med-r1', 5, 45, 0);
      INSERT INTO consumption_history VALUES ('fac-r2', 'med-r1', '[4,5,5,6]');
    `);
    sourceDb.close();

    const bytes = fs.readFileSync(sourceDbPath);
    const baseDs = createClassicPreset();
    const direct = await ingestFromSqliteBuffer(bytes, baseDs, 'replace');
    expect(direct.ok).toBe(true);
    if (direct.ok) {
      expect(direct.counts.facilities).toBe(2);
      expect(direct.counts.routes).toBe(2); // auto-derived default routes
    }

    const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'app.db') });
    const store = initStore(env);
    openStores.push(store);
    const app = createApp(env, store);

    const officerLogin = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'OFFICER' }),
    });
    const officerCookie = officerLogin.headers.get('set-cookie')!.split(';')[0]!;
    const formDenied = new FormData();
    formDenied.append('file', new File([bytes], 'source.sqlite'));
    formDenied.append('mode', 'replace');
    const deniedRes = await app.request('/api/import/db', {
      method: 'POST',
      headers: { Cookie: officerCookie },
      body: formDenied,
    });
    expect(deniedRes.status).toBe(403);

    const dirLogin = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DIRECTOR' }),
    });
    const dirCookie = dirLogin.headers.get('set-cookie')!.split(';')[0]!;
    const formOk = new FormData();
    formOk.append('file', new File([bytes], 'source.sqlite'));
    formOk.append('mode', 'replace');
    const okRes = await app.request('/api/import/db', {
      method: 'POST',
      headers: { Cookie: dirCookie },
      body: formOk,
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      counts: { facilities: number; batches: number };
      dataset: { facilities: Array<{ name: string }> };
    };
    expect(body.counts.facilities).toBe(2);
    expect(body.counts.batches).toBe(2);
    expect(body.dataset.facilities.some((f) => f.name === 'Relational Hub')).toBe(true);
  });

  it('blocks private/local Postgres URLs in prod mode', () => {
    const dir = makeTempDir();
    const prodEnv = {
      ...parseEnv({ DATA_FILE_PATH: path.join(dir, 'app.db') }),
      AUTH_MODE: 'prod' as const,
    };
    expect(isSafeDbConnectionUrl('postgresql://u:p@127.0.0.1:5432/db', prodEnv)).toBe(false);
    expect(isSafeDbConnectionUrl('postgresql://u:p@10.0.0.5:5432/db', prodEnv)).toBe(false);
    expect(isSafeDbConnectionUrl('postgresql://u:p@db.neon.tech:5432/medpulse?sslmode=require', prodEnv)).toBe(true);
  });

  it('auto-detects and upserts an individual facility SQLite DB using FACILITY_SCHEMA_DDL', async () => {
    const dir = makeTempDir();
    const facDbPath = path.join(dir, 'clinic-local.sqlite');
    const facDb = new DatabaseSync(facDbPath);
    facDb.exec(FACILITY_SCHEMA_DDL);
    facDb
      .prepare('INSERT INTO facility_profile VALUES (?, ?, ?, ?, ?, ?)')
      .run('fac-local-1', 'Westside Community Clinic', 'CLINIC', 'West', 400, 1);
    facDb
      .prepare('INSERT INTO medicines VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('med-x', 'Medicine X', 'Critical Care', 'vials', 15, 'LIFE_SAVING', 0, 7, 20);
    facDb
      .prepare('INSERT INTO batches VALUES (?, ?, ?, ?, ?)')
      .run('LOC-X-99', 'med-x', 42, 55, 0);
    facDb
      .prepare('INSERT INTO consumption_history VALUES (?, ?, ?)')
      .run('med-x', '[3,4,3,4]', 0);
    facDb.close();

    const env = parseEnv({ DATA_FILE_PATH: path.join(dir, 'app.db') });
    const store = initStore(env);
    openStores.push(store);
    const app = createApp(env, store);

    const dirLogin = await app.request('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DIRECTOR' }),
    });
    const dirCookie = dirLogin.headers.get('set-cookie')!.split(';')[0]!;

    const ddlRes = await app.request('/api/import/facility-schema.sql', {
      headers: { Cookie: dirCookie },
    });
    expect(ddlRes.status).toBe(200);
    expect(await ddlRes.text()).toContain('CREATE TABLE IF NOT EXISTS facility_profile');

    const form = new FormData();
    form.append('file', new File([fs.readFileSync(facDbPath)], 'clinic-local.sqlite'));
    form.append('mode', 'upsert');
    const ingestRes = await app.request('/api/import/db', {
      method: 'POST',
      headers: { Cookie: dirCookie },
      body: form,
    });
    expect(ingestRes.status).toBe(200);
    const body = (await ingestRes.json()) as {
      dataset: {
        facilities: Array<{ id: string; name: string }>;
        batches: Array<{ id: string; facilityId: string; quantity: number }>;
      };
    };
    expect(body.dataset.facilities.some((f) => f.id === 'fac-local-1')).toBe(true);
    expect(
      body.dataset.batches.some((b) => b.id === 'LOC-X-99' && b.facilityId === 'fac-local-1' && b.quantity === 42),
    ).toBe(true);
  });
});
