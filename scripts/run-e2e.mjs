import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-e2e-'));
const args = process.argv.slice(2);
const playwrightCli = path.resolve('node_modules/@playwright/test/cli.js');

try {
  const result = spawnSync(process.execPath, [playwrightCli, 'test', ...args], {
    stdio: 'inherit',
    env: {
      ...process.env,
      MEDPULSE_E2E_TMP_DIR: tmpDir,
    },
  });
  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
