import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const e2eTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-e2e-'));
const e2eDbPath = path.join(e2eTmpDir, 'medpulse.db');
process.env.MEDPULSE_E2E_TMP_DIR = e2eTmpDir;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 30_000,
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: 'http://localhost:5179',
    headless: true,
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5179',
    reuseExistingServer: false,
    env: {
      ...process.env,
      PORT: '3011',
      API_PORT: '3011',
      VITE_PORT: '5179',
      DATA_FILE_PATH: e2eDbPath,
    },
    timeout: 30_000,
  },
});
