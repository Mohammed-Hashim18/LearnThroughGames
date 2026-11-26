import { defineConfig, mergeConfig } from 'vitest/config';
import vite from './vite.config.ts';

// Unit tests only; the Playwright smoke test (e2e/) runs with `pnpm e2e` against the build.
export default mergeConfig(vite, defineConfig({ test: { include: ['src/**/*.test.ts'] } }));
