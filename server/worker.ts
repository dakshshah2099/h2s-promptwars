import type { ExecutionContext } from 'hono';
import { parseEnv } from './env.js';
import { createApp } from './app.js';
import { createD1Store, type D1Database } from './d1Store.js';

export interface AssetFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface CloudflareBindings {
  DB: D1Database;
  ASSETS?: AssetFetcher;
  [key: string]: unknown;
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

    const env = parseEnv(toStringRecord(bindings));
    const store = createD1Store(bindings.DB, env);
    const app = createApp(env, store);
    return app.fetch(request, bindings, ctx);
  },
};
