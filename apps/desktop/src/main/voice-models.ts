import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';

/**
 * Speech models for voice answers (docs/PRIVACY.md).
 *
 * The overlay recognises speech itself (Whisper, in a worker), but it may not reach the
 * internet: its page only loads model files from `glvoice://models/<repo>/<file>`, served
 * here from `<config folder>/models/`. A file that is not there yet is downloaded once from
 * Hugging Face, only when voice answers are on and only for the allowed models. Nothing about
 * the player is sent: just the file names of a public model. After that, it works offline.
 */
export const VOICE_SCHEME = 'glvoice';

/** The models a player can choose (setting voiceModel) and their Hugging Face repositories. */
export const VOICE_MODELS = {
  tiny: 'onnx-community/whisper-tiny',
  base: 'onnx-community/whisper-base',
  small: 'onnx-community/whisper-small',
} as const;

const ALLOWED_REPOS: readonly string[] = Object.values(VOICE_MODELS);

/** Must run before the app is ready. */
export function registerVoiceScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: VOICE_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ]);
}

export interface VoiceModelOptions {
  /** Where models are kept, e.g. %APPDATA%\game-learning\models. */
  dir: string;
  /** Downloads are allowed only while voice answers are on. */
  allowDownload: () => boolean;
  log: (message: string) => void;
  /** Download progress, for the "getting voice ready" note. */
  onProgress?: (progress: { file: string; received: number; total: number }) => void;
}

/** Serves glvoice://models/… (after app ready). */
export function serveVoiceModels(options: VoiceModelOptions) {
  const downloads = new Map<string, Promise<boolean>>();

  protocol.handle(VOICE_SCHEME, async (request) => {
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const repo = ALLOWED_REPOS.find((r) => path.startsWith(`${r}/`));
    const file = repo ? path.slice(repo.length + 1) : '';
    const local = resolve(options.dir, path);
    if (
      url.host !== 'models' ||
      !repo ||
      !/^[\w.-]+(\/[\w.-]+)*$/.test(file) ||
      file.split('/').includes('..') ||
      !local.startsWith(resolve(options.dir) + sep)
    ) {
      return new Response(null, { status: 404 });
    }
    if (!existsSync(local)) {
      if (!options.allowDownload()) return new Response(null, { status: 403 });
      let download = downloads.get(local);
      if (!download) {
        download = fetchOnce(repo, file, local, options).finally(() => downloads.delete(local));
        downloads.set(local, download);
      }
      if (!(await download)) return new Response(null, { status: 404 });
    }
    return net.fetch(pathToFileURL(local).toString());
  });
}

/** Downloads one model file; false when the repository has no such file. */
async function fetchOnce(
  repo: string,
  file: string,
  local: string,
  options: VoiceModelOptions,
): Promise<boolean> {
  const source = `https://huggingface.co/${repo}/resolve/main/${file}`;
  let response: Response;
  try {
    response = await net.fetch(source);
  } catch (error) {
    options.log(`voice: could not reach Hugging Face for ${file} (${String(error)})`);
    return false;
  }
  if (response.status === 404) return false;
  if (!response.ok || !response.body) {
    options.log(`voice: could not download ${repo}/${file} (HTTP ${response.status})`);
    return false;
  }
  const total = Number(response.headers.get('content-length') ?? 0);
  options.log(`voice: downloading ${repo}/${file} (${Math.round(total / 1e6)} MB), once`);
  mkdirSync(dirname(local), { recursive: true });
  const partial = `${local}.part`;
  let received = 0;
  let reported = 0;
  const body = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
  body.on('data', (chunk: Buffer) => {
    received += chunk.length;
    if (received - reported > 1_000_000 || received === total) {
      reported = received;
      options.onProgress?.({ file, received, total });
    }
  });
  try {
    await pipeline(body, createWriteStream(partial));
    renameSync(partial, local);
    return true;
  } catch (error) {
    rmSync(partial, { force: true });
    options.log(`voice: download of ${file} failed (${String(error)})`);
    return false;
  }
}

/**
 * The models folder inside the app's config folder (shared by all players). GL_VOICE_MODELS
 * points elsewhere, e.g. so tests that start with a fresh config folder do not download again.
 */
export const voiceModelsDir = (configDir: string) =>
  process.env.GL_VOICE_MODELS ?? join(configDir, 'models');
