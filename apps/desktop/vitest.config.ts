import { defineConfig } from 'vitest/config';

// Unit tests only; e2e/*.spec.ts are Playwright tests of the built app.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
});
