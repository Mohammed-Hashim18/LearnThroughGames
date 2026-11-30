import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { PackManifest } from './schema.ts';

/**
 * One-file packs: a content pack as a single `.glpack` file (a zip), to send on WhatsApp or by
 * e-mail and open with a double click. Only what the game needs travels (the manifest, facts,
 * lessons, questions, voice, pictures, the notes); the transcribed source pages stay behind.
 *
 * Opening one is careful, because the file may come from anyone: only known file types, no paths
 * outside the pack, size limits, and a valid manifest, before anything is written.
 */
export const BUNDLE_EXTENSION = '.glpack';

/** Files a pack may carry (lower case). */
const ALLOWED = /\.(json|md|txt|wav|mp3|ogg|m4a|png|jpe?g|webp|svg)$/;
/** Folders that are not needed to play. */
const SKIPPED = new Set(['source', 'node_modules', '.git']);
export const MAX_BUNDLE_BYTES = 300 * 1024 * 1024;
export const MAX_BUNDLE_FILES = 5_000;

export class BundleError extends Error {}

/** A pack with the same id is already installed: the app asks before replacing it. */
export class BundleExistsError extends BundleError {
  constructor(readonly manifest: PackManifest) {
    super(`a pack with the id "${manifest.id}" is already on this PC`);
  }
}

/** Zips a pack folder into the bytes of a `.glpack` file. */
export function bundlePack(dir: string): Uint8Array {
  const root = resolve(dir);
  if (!existsSync(join(root, 'pack.json'))) throw new BundleError(`no pack.json in ${dir}`);
  const files: Record<string, Uint8Array> = {};
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const full = join(folder, entry.name);
      const rel = relative(root, full).split(sep).join('/');
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name)) walk(full);
      } else if (entry.isFile() && ALLOWED.test(entry.name.toLowerCase())) {
        files[rel] = readFileSync(full);
      }
    }
  };
  walk(root);
  // Voice files are already compressed; text compresses well.
  return zipSync(files, { level: 6 });
}

/** A path inside the bundle that is safe to write: relative, no "..", no drive or backslash. */
export function safeEntryName(name: string): boolean {
  if (name.length === 0 || name.length > 200) return false;
  if (name.startsWith('/') || name.includes('\\') || name.includes(':')) return false;
  const parts = name.split('/');
  return parts.every((p) => p.length > 0 && p !== '.' && p !== '..');
}

export interface InstalledPack {
  dir: string;
  manifest: PackManifest;
}

/**
 * Checks a `.glpack` and installs it as `<packsRoot>/<pack id>` (replacing an older copy of the
 * same pack). Throws BundleError, writing nothing, when anything is wrong.
 */
export function installBundle(
  bytes: Uint8Array,
  packsRoot: string,
  options: { replace?: boolean } = {},
): InstalledPack {
  if (bytes.byteLength > MAX_BUNDLE_BYTES) throw new BundleError('the file is too big');
  let total = 0;
  let count = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        count++;
        total += file.originalSize;
        if (count > MAX_BUNDLE_FILES || total > MAX_BUNDLE_BYTES) {
          throw new BundleError('the pack is too big');
        }
        return !file.name.endsWith('/');
      },
    });
  } catch (error) {
    if (error instanceof BundleError) throw error;
    throw new BundleError('this is not a pack file (it could not be opened)');
  }
  for (const name of Object.keys(entries)) {
    if (!safeEntryName(name))
      throw new BundleError(`a file in the pack has an unsafe name: ${name}`);
    const base = name.split('/').at(-1)?.toLowerCase() ?? '';
    if (!ALLOWED.test(base)) throw new BundleError(`a file in the pack is not allowed: ${name}`);
  }
  const manifestBytes = entries['pack.json'];
  if (!manifestBytes) throw new BundleError('the file has no pack.json');
  let manifest: PackManifest;
  try {
    manifest = PackManifest.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
  } catch {
    throw new BundleError('the pack.json in the file is not valid');
  }

  const root = resolve(packsRoot);
  const target = join(root, manifest.id);
  // Never replace a pack (made from notes, reviewed, studied) without asking first.
  if (existsSync(target) && !options.replace) throw new BundleExistsError(manifest);
  const staging = join(root, `.installing-${manifest.id}-${Date.now()}`);
  mkdirSync(staging, { recursive: true });
  try {
    for (const [name, data] of Object.entries(entries)) {
      const out = resolve(staging, name);
      if (!out.startsWith(staging + sep)) throw new BundleError(`unsafe path: ${name}`);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, data);
    }
    if (existsSync(target)) rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  return { dir: target, manifest };
}

/** The size of a pack folder's bundle-worthy files, for a "Share (3 MB)" label. */
export function packBytes(dir: string): number {
  let total = 0;
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const full = join(folder, entry.name);
      if (entry.isDirectory() && !SKIPPED.has(entry.name)) walk(full);
      else if (entry.isFile() && ALLOWED.test(entry.name.toLowerCase()))
        total += statSync(full).size;
    }
  };
  walk(resolve(dir));
  return total;
}
