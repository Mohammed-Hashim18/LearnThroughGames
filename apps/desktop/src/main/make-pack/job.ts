import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { FakeLlm } from '@game-learning/pipeline/fake-llm';
import {
  MakePackError,
  makePack,
  packFromAnswer,
  toMakePackError,
} from '@game-learning/pipeline/make-pack';
import {
  GeminiProvider,
  type LlmProvider,
  SawtakProvider,
  type TtsProvider,
} from '@game-learning/providers';
import type {
  MakePackProgress,
  MakePackRequest,
  MakePackResult,
} from '../../shared/make-pack-bridge.ts';
import { type KeyStore, redact } from './key-store.ts';
import { packId, UNFINISHED_PREFIX } from './my-packs.ts';

export interface JobDeps {
  /** <configDir>/packs */
  packsRoot: string;
  keys: KeyStore;
  env: NodeJS.ProcessEnv;
  log: (message: string) => void;
  /** Checks a key with Google before the work starts (default: checkGeminiKey). */
  checkKey?: (key: string, signal: AbortSignal) => Promise<KeyCheck>;
  /** For tests: the AI to use instead of Gemini or the fake one. */
  llm?: LlmProvider;
  now?: () => Date;
}

export type KeyCheck = 'ok' | 'bad-key' | 'network';

/** GL_FAKE_LLM=1: a fake AI answers, so tests and CI need no key and no internet. */
export const isTestMode = (env: NodeJS.ProcessEnv) => env.GL_FAKE_LLM === '1';

/** A voice for this language: Sawtak for Arabic (paid, when configured), Gemini for English. */
export function voiceAvailable(env: NodeJS.ProcessEnv): { ar: boolean; en: boolean } {
  if (isTestMode(env)) return { ar: false, en: false };
  return { ar: Boolean(env.SAWTAK_API_KEY && env.SAWTAK_VOICE), en: true };
}

const GEMINI_MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1';

/**
 * A quick, free call that tells a wrong key (Google answers 400/401/403) from no internet, before
 * the long work starts. The key goes only in a header, to Google.
 */
export async function checkGeminiKey(
  key: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  log: (message: string) => void = () => {},
): Promise<KeyCheck> {
  try {
    const response = await fetchImpl(GEMINI_MODELS_URL, {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if ([400, 401, 403].includes(response.status)) {
      log(`Google refused the key (HTTP ${response.status})`);
      return 'bad-key';
    }
    return 'ok';
  } catch (error) {
    if (signal.aborted) throw new MakePackError('cancelled');
    if (error instanceof Error && error.name === 'TimeoutError') return 'network';
    return 'network';
  }
}

/** Waits `ms`, or stops at once when the person cancels. */
function abortableWait(signal: AbortSignal) {
  return (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(new MakePackError('cancelled'));
      const timer = setTimeout(resolve, ms);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new MakePackError('cancelled'));
        },
        { once: true },
      );
    });
}

/**
 * Makes one pack in the main process: picks the key, checks it, runs the pipeline into a hidden
 * folder and moves it into <packs>/<id> when everything passed. Never throws: failures come back
 * as a code the window explains. The key never appears in a log line or a progress message.
 */
export async function runMakePackJob(
  request: MakePackRequest,
  pdfFile: string | undefined,
  deps: JobDeps,
  signal: AbortSignal,
  onProgress: (progress: MakePackProgress) => void,
): Promise<MakePackResult> {
  const testMode = isTestMode(deps.env);
  let key: string | undefined;
  let working: string | undefined;
  try {
    if (request.key?.trim()) deps.keys.save(request.key);
  } catch {
    // Never the key itself: only what is wrong with it.
    const typed = request.key?.trim() ?? '';
    const notes = [`${typed.length} characters`];
    if (/\s/.test(typed)) notes.push('has spaces');
    if (/["'`]/.test(typed)) notes.push('has quotes');
    deps.log(`make pack: the key does not look like a Gemini key (${notes.join(', ')})`);
    return { ok: false, code: 'bad-key' };
  }
  key = deps.keys.get().key;
  const log = (message: string) => deps.log(`make pack: ${redact(message, key)}`);
  const ownAi = request.mode === 'own-ai';

  try {
    if (!deps.llm && !testMode && !ownAi) {
      if (!key) return { ok: false, code: 'no-key' };
      const check = deps.checkKey
        ? await deps.checkKey(key, signal)
        : await checkGeminiKey(key, signal, fetch, log);
      if (check !== 'ok') return { ok: false, code: check };
    }
    if (request.usePdf && (ownAi || !pdfFile)) return { ok: false, code: 'bad-file' };

    const gemini =
      key && !testMode && !deps.llm && !ownAi
        ? new GeminiProvider({
            apiKeys: [key],
            model: 'gemini-3.5-flash',
            ladderRounds: 2,
            wait: abortableWait(signal),
            log: (message) => {
              log(message);
              onProgress({ type: 'log', phase: 'read', message: redact(message, key) });
            },
          })
        : undefined;
    const llm: LlmProvider =
      deps.llm ?? gemini ?? new FakeLlm({ delayMs: Number(deps.env.GL_FAKE_LLM_DELAY_MS ?? 250) });
    const tts = request.voice ? voiceFor(request.language, deps.env, gemini, log) : undefined;

    const now = deps.now?.() ?? new Date();
    const id = packId(request.title, now);
    working = join(deps.packsRoot, `${UNFINISHED_PREFIX}${id}`);
    const finalDir = join(deps.packsRoot, id);
    log(
      `starting ${id} (${request.language}, ${ownAi ? 'own AI answer' : request.usePdf ? 'PDF' : 'notes'})`,
    );
    let phase: MakePackProgress['phase'] = 'read';
    const audience: { grade?: number; ageRange?: string } = {};
    if (request.grade !== undefined && Number.isInteger(request.grade)) {
      audience.grade = request.grade;
    }
    if (request.ageRange?.trim()) audience.ageRange = request.ageRange.trim().slice(0, 20);
    const onEvent = (event: MakePackProgress) => {
      phase = event.phase;
      if (event.type === 'log') {
        log(event.message);
        onProgress({ type: 'log', phase, message: redact(event.message, key) });
      } else {
        onProgress(event);
      }
    };
    const summary = ownAi
      ? await packFromAnswer({
          dir: working,
          id,
          title: request.title.trim().slice(0, 80),
          language: request.language,
          audience,
          notes: request.notes,
          answer: request.answer ?? '',
          ...(tts ? { tts } : {}),
          signal,
          onEvent,
        })
      : await makePack({
          dir: working,
          id,
          title: request.title.trim().slice(0, 80),
          language: request.language,
          audience,
          source:
            request.usePdf && pdfFile
              ? { kind: 'pdf', file: pdfFile }
              : { kind: 'text', text: request.notes },
          llm,
          ...(tts ? { tts } : {}),
          signal,
          onEvent,
        });
    await rename(working, finalDir);
    log(
      `done: ${summary.lessons} lessons, ${summary.facts} facts, ${summary.questions} questions in ${Math.round(summary.ms / 1000)} s`,
    );
    return { ok: true, summary: { ...summary, dir: finalDir } };
  } catch (error) {
    const failure = signal.aborted ? new MakePackError('cancelled') : toMakePackError(error);
    log(`failed (${failure.code}): ${failure.message}`);
    return { ok: false, code: failure.code };
  } finally {
    // Whatever happened, no half-made pack stays behind.
    if (working) await rm(working, { recursive: true, force: true }).catch(() => {});
  }
}

function voiceFor(
  language: 'ar' | 'en',
  env: NodeJS.ProcessEnv,
  gemini: GeminiProvider | undefined,
  log: (message: string) => void,
): TtsProvider | undefined {
  if (language === 'ar') {
    const apiKey = env.SAWTAK_API_KEY;
    const voice = env.SAWTAK_VOICE;
    return apiKey && voice ? new SawtakProvider({ apiKey, voice, log }) : undefined;
  }
  return gemini;
}
