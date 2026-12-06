import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { D1Database, D1PreparedStatement } from '../server/d1Store.js';
import { CURRENT_SCHEMA_VERSION } from '../server/storeSchema.js';
import worker from '../server/worker.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

function createMockD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:');

  function makeStmt(query: string, bound: unknown[] = []): D1PreparedStatement {
    return {
      bind(...values: unknown[]) {
        return makeStmt(query, values);
      },
      async first<T = Record<string, unknown>>() {
        const row = sqlite.prepare(query).get(...(bound as never[])) as T | undefined;
        return row ?? null;
      },
      async all<T = Record<string, unknown>>() {
        const results = sqlite.prepare(query).all(...(bound as never[])) as T[];
        return { results };
      },
      async run() {
        sqlite.prepare(query).run(...(bound as never[]));
        return { success: true };
      },
    };
  }

  return {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      const out: T[] = [];
      for (const s of statements) {
        out.push((await s.run()) as T);
      }
      return out;
    },
  };
}

describe('Cloudflare Worker + D1 adapter', () => {
  it('auto-migrates, seeds D1, and serves /api/health and /api/auth/demo-login', async () => {
    const db = createMockD1();
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} };

    const healthRes = await worker.fetch(
      new Request('https://medpulse.example/api/health'),
      { DB: db, AUTH_MODE: 'demo' },
      ctx,
    );
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; schemaVersion: number };
    expect(health.status).toBe('ok');
    expect(health.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);

    const loginRes = await worker.fetch(
      new Request('https://medpulse.example/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'DIRECTOR' }),
      }),
      { DB: db, AUTH_MODE: 'demo' },
      ctx,
    );
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get('set-cookie')).toContain('medpulse_session=');
  });

  it('falls back to in-memory store when DB binding is omitted', async () => {
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} };
    const healthRes = await worker.fetch(
      new Request('https://medpulse.example/api/health'),
      { AUTH_MODE: 'demo' },
      ctx,
    );
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; schemaVersion: number };
    expect(health.status).toBe('ok');
    expect(health.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});
