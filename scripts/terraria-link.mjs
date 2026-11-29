/**
 * Links the Terraria mod into tModLoader's ModSources folder, so tModLoader can build it:
 * Workshop → Develop Mods → Game Learning → Build + Reload. A directory junction (no admin
 * rights needed on Windows): edits in the repo show up in tModLoader at once.
 *
 *   pnpm terraria:link
 *
 * ModSources is Documents\My Games\Terraria\tModLoader\ModSources (created by tModLoader the
 * first time it runs). Another folder: pnpm terraria:link <ModSources folder>.
 */
import { existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const mod = join(root, 'integrations', 'terraria', 'GameLearning');
const modSources = process.argv[2]
  ? resolve(process.argv[2])
  : join(homedir(), 'Documents', 'My Games', 'Terraria', 'tModLoader', 'ModSources');
const target = join(modSources, 'GameLearning');

if (!existsSync(join(modSources, '..'))) {
  console.error(
    `tModLoader's folder was not found (${join(modSources, '..')}).\n` +
      'Install tModLoader from Steam and start it once, then run this again.',
  );
  process.exit(1);
}
mkdirSync(modSources, { recursive: true });

if (existsSync(target) || isLink(target)) {
  const current = isLink(target) ? resolve(readlinkSync(target)) : undefined;
  if (current === resolve(mod)) {
    console.log(`Already linked: ${target} → ${mod}`);
    process.exit(0);
  }
  console.error(`${target} already exists and is not a link to this repo. Move it away first.`);
  process.exit(1);
}

symlinkSync(mod, target, 'junction');
console.log(`Linked ${target} → ${mod}`);
console.log('In tModLoader: Workshop → Develop Mods → Game Learning → Build + Reload.');

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}
