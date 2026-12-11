import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// In this sandbox Chromium's system deps were extracted (no root) into a
// user prefix; point the loader at them when present.
const DEPS = '/workspace/.chrome-deps';
const libDirs = [
  `${DEPS}/usr/lib/aarch64-linux-gnu`,
  `${DEPS}/lib/aarch64-linux-gnu`
].filter((p) => existsSync(p));
if (libDirs.length) {
  process.env.LD_LIBRARY_PATH = libDirs.concat(process.env.LD_LIBRARY_PATH ?? '').join(':');
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'off',
    // A fixed viewport makes coordinate spot-checks deterministic.
    viewport: { width: 1280, height: 900 }
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } }
  ],
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 60000
  }
});
