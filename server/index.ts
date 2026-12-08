import { serve } from '@hono/node-server';
import { parseEnv } from './env.js';
import { initStore } from './store.js';
import { createApp } from './app.js';
import { attachLiveVoiceServer } from './liveVoice.js';

try {
  process.loadEnvFile?.();
} catch {
  // .env is optional; environment variables may be provided by the host
}

const env = parseEnv();
const store = initStore(env);
const app = createApp(env, store);

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(
    `MedPulse AI API listening on http://localhost:${info.port} (auth=${env.AUTH_MODE}, schema=v${store.getState().schemaVersion})`,
  );
});
attachLiveVoiceServer(server, env, store);
