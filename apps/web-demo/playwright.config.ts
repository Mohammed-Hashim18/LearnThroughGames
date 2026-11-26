import { defineConfig, devices } from '@playwright/test';

/**
 * Smoke test of the built web demo (`pnpm --filter @game-learning/web-demo e2e` builds it
 * first). Needs a Playwright browser once: `pnpm --filter @game-learning/web-demo exec
 * playwright install chromium`. SCREENSHOTS=1 also saves screenshots to ./screenshots.
 */
const port = 4179;
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}/`,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env.CI,
  },
});
