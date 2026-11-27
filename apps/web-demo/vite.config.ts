import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const examples = resolve(import.meta.dirname, '../../content/examples');

/**
 * Optional voice: the example packs' audio files are generated and not in git. With
 * DEMO_AUDIO=1 the build copies any that exist (content/examples/<pack>/audio/<id>.wav) to
 * dist/audio/<pack>/ and the questions are read aloud. Without it, the demo has no audio and the
 * bundle stays small.
 */
function demoAudio(): Plugin {
  const id = 'virtual:demo-audio';
  const enabled = process.env.DEMO_AUDIO === '1';
  const found = (): Record<string, string[]> => {
    if (!enabled || !existsSync(examples)) return {};
    const result: Record<string, string[]> = {};
    for (const pack of readdirSync(examples)) {
      const dir = resolve(examples, pack, 'audio');
      if (!existsSync(dir)) continue;
      result[pack] = readdirSync(dir)
        .filter((f) => f.endsWith('.wav'))
        .map((f) => f.slice(0, -4));
    }
    return result;
  };
  return {
    name: 'demo-audio',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return undefined;
      const audio = found();
      if (this.meta.watchMode === false) {
        for (const [pack, ids] of Object.entries(audio)) {
          for (const qid of ids) {
            this.emitFile({
              type: 'asset',
              fileName: `audio/${pack}/${qid}.wav`,
              source: readFileSync(resolve(examples, pack, 'audio', `${qid}.wav`)),
            });
          }
        }
      }
      return `export const audio = ${JSON.stringify(audio)};`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = /\/audio\/([a-z0-9-]+)\/([a-z0-9-]+)\.wav$/.exec(req.url ?? '');
        const file = match && resolve(examples, match[1] ?? '', 'audio', `${match[2]}.wav`);
        if (!enabled || !file || !existsSync(file)) return next();
        res.setHeader('content-type', 'audio/wav');
        res.end(readFileSync(file));
      });
    },
  };
}

/**
 * The web demo. `base` is where the site is served from: './' (default) works on any sub-path,
 * e.g. GitHub Pages at /LearnThroughGames/play/. Override with DEMO_BASE=/some/path/.
 */
export default defineConfig({
  base: process.env.DEMO_BASE ?? './',
  plugins: [react(), demoAudio()],
  build: { target: 'es2022', chunkSizeWarningLimit: 600 },
  server: { fs: { allow: [resolve(import.meta.dirname, '../..')] } },
});
