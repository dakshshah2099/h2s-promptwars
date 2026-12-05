import { Hono } from 'hono';
import type { AppEnv } from './env.js';
import type { Store } from './store.js';

export function createApp(env: AppEnv, store: Store): Hono {
  const app = new Hono();

  app.get('/api/health', (c) => {
    const state = store.getState();
    return c.json({
      status: 'ok',
      schemaVersion: state.schemaVersion,
      authMode: env.AUTH_MODE,
      defaultScenario: env.DEFAULT_SCENARIO,
      scenarioId: state.scenarioId,
      currentSimDay: state.currentSimDay,
    });
  });

  return app;
}
