import type { ExecutionContext } from 'hono';
import { parseEnv, type AppEnv } from './env.js';
import { createApp } from './app.js';
import { createD1Store, type D1Database } from './d1Store.js';
import { createInitialSeedState, type Store, type StoreState } from './storeSchema.js';

export interface AssetFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface CloudflareBindings {
  DB?: D1Database;
  ASSETS?: AssetFetcher;
  [key: string]: unknown;
}

let memoryState: StoreState | null = null;
const memoryAppCache = new Map<string, ReturnType<typeof createApp>>();
const d1AppCache = new WeakMap<D1Database, Map<string, ReturnType<typeof createApp>>>();

function createMemoryStore(env: AppEnv): Store {
  return {
    getState: () => {
      if (!memoryState) {
        memoryState = createInitialSeedState(env);
      }
      return memoryState;
    },
    setState: (next: StoreState) => {
      memoryState = { ...next, version: (memoryState?.version ?? 0) + 1 };
    },
    mutateState: async <T>(
      fn: (current: StoreState) => { next: StoreState; result: T } | Promise<{ next: StoreState; result: T }>,
    ): Promise<T> => {
      if (!memoryState) {
        memoryState = createInitialSeedState(env);
      }
      const prev = memoryState;
      const { next, result } = await fn(prev);
      if (next !== prev) {
        memoryState = { ...next, version: (prev.version ?? 0) + 1 };
      }
      return result;
    },
  };
}

function getOrCreateApp(bindings: CloudflareBindings, rawEnv: Record<string, string | undefined>) {
  const envKey = JSON.stringify(rawEnv);
  if (bindings.DB) {
    let byEnv = d1AppCache.get(bindings.DB);
    if (!byEnv) {
      byEnv = new Map();
      d1AppCache.set(bindings.DB, byEnv);
    }
    let app = byEnv.get(envKey);
    if (!app) {
      const env = parseEnv(rawEnv);
      app = createApp(env, createD1Store(bindings.DB, env));
      byEnv.set(envKey, app);
    }
    return app;
  }
  let app = memoryAppCache.get(envKey);
  if (!app) {
    const env = parseEnv(rawEnv);
    app = createApp(env, createMemoryStore(env));
    memoryAppCache.set(envKey, app);
  }
  return app;
}

function toStringRecord(bindings: CloudflareBindings): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(bindings)) {
    if (typeof v === 'string') {
      out[k] = v;
    }
  }
  return out;
}

export default {
  async fetch(
    request: Request,
    bindings: CloudflareBindings,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/') && bindings.ASSETS) {
      return bindings.ASSETS.fetch(request);
    }

    const app = getOrCreateApp(bindings, toStringRecord(bindings));
    return app.fetch(request, bindings, ctx);
  },
};
