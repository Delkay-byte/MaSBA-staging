import { defineConfig, devices } from '@playwright/test';

// Allow an isolated port when another worktree is running its own E2E suite.
const e2ePort = process.env.MASBA_E2E_PORT ?? '48123';
const baseURL = `http://127.0.0.1:${e2ePort}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: {
    // Run Vite directly instead of through `npm run preview`: on Windows the
    // npm wrapper can leave the child preview process alive after Playwright
    // stops the web server, serving a stale build on the next run.
    command: `npm run build && node node_modules/vite/bin/vite.js preview --port ${e2ePort} --strictPort --host 127.0.0.1`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 5'] } },
  ],
});
