import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      // A page that may use the relay from a browser, for the Origin tests.
      miniflare: { bindings: { ALLOWED_ORIGINS: 'https://ok.example' } },
    }),
  ],
});
