import fs from 'node:fs';

export default async function globalTeardown() {
  const dir = process.env.MEDPULSE_E2E_TMP_DIR;
  if (dir && fs.existsSync(dir)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // On Windows, Playwright's webServer process may still hold the SQLite file handle until after teardown
    }
  }
}
