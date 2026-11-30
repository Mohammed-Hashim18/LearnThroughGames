import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

export default defineConfig({
  main: {
    // Bundle everything (workspace packages and npm packages) so the installed app needs no
    // node_modules. ws's optional native speed-ups are left out; ws works without them.
    build: { rollupOptions: { external: ['bufferutil', 'utf-8-validate'] } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        // One preload per window: the overlay cannot change settings, the settings window
        // cannot answer questions.
        input: {
          index: resolve(import.meta.dirname, 'src/preload/index.ts'),
          settings: resolve(import.meta.dirname, 'src/preload/settings.ts'),
          home: resolve(import.meta.dirname, 'src/preload/home.ts'),
          'make-pack': resolve(import.meta.dirname, 'src/preload/make-pack.ts'),
          map: resolve(import.meta.dirname, 'src/preload/map.ts'),
          review: resolve(import.meta.dirname, 'src/preload/review.ts'),
        },
        output: { format: 'cjs' },
      },
    },
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    plugins: [react()],
    // The speech-recognition worker (voice answers) is an ES module.
    worker: { format: 'es' },
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/renderer/index.html'),
          settings: resolve(import.meta.dirname, 'src/renderer/settings.html'),
          home: resolve(import.meta.dirname, 'src/renderer/home.html'),
          'make-pack': resolve(import.meta.dirname, 'src/renderer/make-pack.html'),
          'knowledge-map': resolve(import.meta.dirname, 'src/renderer/knowledge-map.html'),
          review: resolve(import.meta.dirname, 'src/renderer/review.html'),
        },
      },
    },
  },
});
