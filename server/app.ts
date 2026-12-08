import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { AiRouterService } from './ai.js';
import { requireAuth } from './auth.js';
import type { AppEnv } from './env.js';
import type { ProdAuthDeps } from './prodAuth.js';
import { registerAiRoutes } from './routes/ai.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerOperationRoutes } from './routes/operations.js';
import { registerScenarioRoutes } from './routes/scenarios.js';
import { registerUserRoutes } from './routes/users.js';
import type { Store } from './store.js';

export function createApp(
  env: AppEnv,
  store: Store,
  prodDeps: ProdAuthDeps & { aiFetchImpl?: typeof fetch } = {},
): Hono {
  const app = new Hono();
  const auth = requireAuth(env, store);
  const aiRouter = new AiRouterService(env, prodDeps.aiFetchImpl);

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
      },
    }),
  );

  app.use('/api/*', async (c, next) => {
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method) &&
      c.req.path !== '/api/integrations/sync'
    ) {
      const origin = c.req.header('Origin');
      if (origin) {
        const originUrl = new URL(origin);
        const reqOrigin = new URL(c.req.url).origin;
        const appUrl = new URL(env.APP_URL);
        const isLocalOrigin =
          originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1';
        const isLocalApp =
          appUrl.hostname === 'localhost' || appUrl.hostname === '127.0.0.1';
        if (origin !== reqOrigin && origin !== appUrl.origin && !(isLocalOrigin && isLocalApp)) {
          return c.json({ error: 'Cross-origin request blocked' }, 403);
        }
      }
    }
    await next();
  });

  registerAuthRoutes(app, env, store, aiRouter, prodDeps);
  registerOperationRoutes(app, env, store, auth, prodDeps);
  registerScenarioRoutes(app, env, store, auth);
  registerUserRoutes(app, store, auth);
  registerAiRoutes(app, env, store, auth, aiRouter);

  return app;
}
