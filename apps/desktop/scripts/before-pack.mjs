// electron-builder beforePack hook: the example packs the app starts with must carry their
// voice files. Audio is not in git (`pnpm pipeline audio`), so a build from a fresh clone would
// otherwise ship a silent installer without any warning.
// GL_ALLOW_NO_VOICE=1 builds anyway (e.g. a test build without the voice files).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const examples = resolve(import.meta.dirname, '../../../content/examples');
/** The packs a new player gets (EXAMPLE_FOR in src/main/index.ts). */
const DEFAULT_PACKS = ['solar-system', 'arabic-animals'];

export default async function beforePack() {
  const missing = [];
  for (const pack of DEFAULT_PACKS) {
    const audio = join(examples, pack, 'audio');
    const questions = JSON.parse(readFileSync(join(examples, pack, 'questions.json'), 'utf8'));
    const wavs = new Set(existsSync(audio) ? readdirSync(audio) : []);
    const silent = questions.filter((q) => !wavs.has(`${q.id}.wav`)).map((q) => q.id);
    if (wavs.size === 0) missing.push(`${pack}: no voice files at all (${audio})`);
    else if (silent.length) {
      console.warn(`  • ${pack}: ${silent.length} question(s) without voice: ${silent.join(', ')}`);
    }
  }
  if (missing.length === 0) return;
  const message = [
    'The example packs have no voice files:',
    ...missing.map((m) => `  ${m}`),
    'Make them with `pnpm pipeline audio` (or copy the audio folders), or set GL_ALLOW_NO_VOICE=1.',
  ].join('\n');
  if (process.env.GL_ALLOW_NO_VOICE === '1') console.warn(message);
  else throw new Error(message);
}
