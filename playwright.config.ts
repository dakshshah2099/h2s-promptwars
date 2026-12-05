import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const e2eDbPath = path.join(os.tmpdir(), `medpulse-e2e-${process.pid}.db`);

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: false,
    env: {
      ...process.env,
      DATA_FILE_PATH: e2eDbPath,
    },
    timeout: 30_000,
  },
});
