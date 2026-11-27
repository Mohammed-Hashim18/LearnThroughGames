import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ApiError, GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type {
  GenerateJsonRequest,
  GenerateRequest,
  LlmProvider,
  Part,
  SpeakOptions,
  SpeechAudio,
  TtsProvider,
} from './types.ts';
import { pcmToWav } from './wav.ts';

export interface GeminiOptions {
  /** One or more API keys. Later keys are used when earlier ones hit a quota or fail. */
  apiKeys: string[];
  model: string;
  /** Text-to-speech model (default: gemini-3.8-flash-tts). */
  ttsModel?: string;
  /** Prebuilt voice name (default: Charon). */
  voice?: string;
  /**
   * Text models to try after `model` when a request does not give its own `models` ladder.
   * Default: gemini-3.5-flash, gemini-3.5-flash-lite.
   */
  fallbackModels?: string[];
  /**
   * File where busy / exhausted models are remembered between runs, so each new process
   * does not wait on the same overloaded model again.
   */
  statusFile?: string;
  /** Maximum attempts per request across all keys before giving up. */
  maxAttempts?: number;
  /** Time limit for one request (default 3 minutes: strong models can think for a while). */
  timeoutMs?: number;
  /**
   * How many times to go through the whole model ladder when every model is busy, waiting
   * 1 minute, then 2, … between rounds (default 3). Daily limits are not retried.
   */
  ladderRounds?: number;
  /** For tests: make a client for one key, and wait without real time passing. */
  createClient?: (apiKey: string, timeoutMs: number) => GoogleGenAI;
  wait?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

/** Reads GEMINI_API_KEY, GEMINI_API_KEY1, GEMINI_API_KEY2, … from the environment. */
export function geminiKeysFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return Object.keys(env)
    .filter((name) => /^GEMINI_API_KEY\d*$/.test(name))
    .sort()
    .map((name) => env[name]?.trim() ?? '')
    .filter((key) => key.length > 0);
}

export class GeminiProvider implements LlmProvider, TtsProvider {
  readonly id = 'gemini';
  readonly #clients: GoogleGenAI[];
  readonly #model: string;
  readonly #ttsModel: string;
  readonly #voice: string;
  readonly #fallbackModels: string[];
  /** Models out of daily quota or not available to this key: never retried in later rounds. */
  readonly #longBlocks = new Set<string>();
  /** Model name → time (ms) until which it is skipped (busy, daily limit, not allowed). */
  readonly #skipUntil: Map<string, number>;
  readonly #statusFile: string | undefined;
  readonly #maxAttempts: number;
  readonly #ladderRounds: number;
  readonly #wait: (ms: number) => Promise<void>;
  readonly #log: (message: string) => void;
  #current = 0;
  #lastModel: string | undefined;

  /** The model that answered the last request (strong-to-weak ladders may fall back). */
  get lastModel(): string | undefined {
    return this.#lastModel;
  }

  constructor(options: GeminiOptions) {
    if (options.apiKeys.length === 0) throw new Error('GeminiProvider needs at least one API key');
    const createClient = options.createClient ?? defaultClient;
    // Strong models can think for a while; a 3-minute timeout avoids hanging forever.
    this.#clients = options.apiKeys.map((key) => createClient(key, options.timeoutMs ?? 180_000));
    this.#model = options.model;
    this.#ttsModel = options.ttsModel ?? 'gemini-3.8-flash-tts';
    this.#voice = options.voice ?? 'Charon';
    this.#fallbackModels = options.fallbackModels ?? ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];
    this.#maxAttempts = options.maxAttempts ?? 6;
    this.#ladderRounds = options.ladderRounds ?? 3;
    this.#wait = options.wait ?? sleep;
    this.#log = options.log ?? (() => {});
    this.#statusFile = options.statusFile;
    this.#skipUntil = loadStatus(options.statusFile);
  }

  async generateText(req: GenerateRequest): Promise<string> {
    return this.#call(req);
  }

  async generateJson<T>(req: GenerateJsonRequest<T>): Promise<T> {
    const jsonSchema = z.toJSONSchema(req.schema, { target: 'draft-2020-12' });
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const text = await this.#call(req, jsonSchema);
      try {
        return req.schema.parse(JSON.parse(text));
      } catch (error) {
        lastError = error;
        this.#log(`gemini: answer did not match the schema (attempt ${attempt}), retrying`);
      }
    }
    throw new Error(`Gemini returned invalid JSON twice: ${String(lastError)}`);
  }

  /** Reads `text` aloud. The language is detected from the text. Returns a WAV file. */
  async speak(text: string, options: SpeakOptions = {}): Promise<SpeechAudio> {
    const response = await this.#withRetry([options.model ?? this.#ttsModel], (client, model) =>
      client.models.generateContent({
        model,
        // gemini-2.5 TTS sometimes answers a question instead of reading it, so it gets a short
        // direction. Newer models read the direction aloud, so they get the text only.
        contents: [
          {
            role: 'user',
            parts: [{ text: model.includes('2.5') ? `Say clearly: ${text}` : text }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: options.voice ?? this.#voice } },
          },
        },
      }),
    );
    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const audio = parts.find((p) => p.inlineData?.data)?.inlineData;
    if (!audio?.data) {
      const reason =
        response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason ?? 'unknown';
      throw new Error(`Gemini returned no audio (${reason})`);
    }
    const bytes = new Uint8Array(Buffer.from(audio.data, 'base64'));
    // Newer models (gemini-3.8-*-tts) send a ready WAV file; older ones raw 16-bit PCM,
    // e.g. "audio/L16;codec=pcm;rate=24000".
    if (/wav/i.test(audio.mimeType ?? '')) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const byteRate = bytes.length >= 44 ? view.getUint32(28, true) : 48_000;
      return { mimeType: 'audio/wav', data: bytes, seconds: (bytes.length - 44) / byteRate };
    }
    const rate = Number(/rate=(\d+)/.exec(audio.mimeType ?? '')?.[1] ?? 24000);
    return {
      mimeType: 'audio/wav',
      data: pcmToWav(bytes, rate),
      seconds: bytes.length / (rate * 2),
    };
  }

  async #call(req: GenerateRequest, jsonSchema?: unknown): Promise<string> {
    const primary = req.model ?? this.#model;
    const models = req.models?.length
      ? req.models
      : [primary, ...this.#fallbackModels.filter((m) => m !== primary)];
    const response = await this.#withRetry(models, (client, model) =>
      client.models.generateContent({
        model,
        contents: [{ role: 'user', parts: req.parts.map(toGeminiPart) }],
        config: {
          ...(req.system ? { systemInstruction: req.system } : {}),
          ...(req.temperature === undefined ? {} : { temperature: req.temperature }),
          ...(jsonSchema
            ? { responseMimeType: 'application/json', responseJsonSchema: jsonSchema }
            : {}),
        },
      }),
    );
    const text = response.text;
    if (!text) {
      throw new Error(
        `Gemini returned no text (finish: ${response.candidates?.[0]?.finishReason})`,
      );
    }
    return text;
  }

  /**
   * Tries the models in order (strongest first) and returns the first answer.
   * - Overloaded (503), timeouts, server errors: retry once, then move to the next model and
   *   skip this one for 5 minutes.
   * - Per-minute limit (429): try the other API key, then wait and retry.
   * - Daily limit (429 "PerDay") or a model this key cannot use (400/403/404): skip the model
   *   for the rest of the run.
   */
  async #withRetry<T>(
    models: string[],
    request: (client: GoogleGenAI, model: string) => Promise<T>,
  ): Promise<T> {
    let lastError: unknown;
    for (let round = 1; round <= this.#ladderRounds; round++) {
      // Later rounds retry models that were only busy, but not ones out of daily quota.
      const ladder = models.filter((m) => (round === 1 ? this.#usable(m) : !this.#blockedLong(m)));
      if (ladder.length === 0) {
        if (round > 1) break;
        ladder.push(models[models.length - 1] as string);
      }
      const result = await this.#tryLadder(ladder, models[0], request);
      if (result.ok) return result.value;
      lastError = result.error;
      if (result.fatal) throw lastError;
      if (round < this.#ladderRounds) {
        const waitMs = 60_000 * round;
        this.#log(
          `gemini: no model could answer; trying again in ${waitMs / 1000}s (round ${round + 1}/${this.#ladderRounds})`,
        );
        await this.#wait(waitMs);
      }
    }
    throw new Error(`No Gemini model could answer (${models.join(', ')}): ${describe(lastError)}`, {
      cause: lastError,
    });
  }

  /** One pass over the ladder. `fatal` means retrying cannot help (a real bad request). */
  async #tryLadder<T>(
    ladder: string[],
    preferred: string | undefined,
    request: (client: GoogleGenAI, model: string) => Promise<T>,
  ): Promise<{ ok: true; value: T } | { ok: false; error: unknown; fatal: boolean }> {
    let lastError: unknown;
    for (const model of ladder) {
      let failures = 0;
      let limited = 0;
      let delayMs = 15_000;
      for (let attempt = 1; attempt <= this.#maxAttempts; attempt++) {
        const client = this.#clients[this.#current % this.#clients.length] as GoogleGenAI;
        try {
          const value = await request(client, model);
          this.#lastModel = model;
          if (model !== preferred) this.#log(`gemini: answered by ${model}`);
          return { ok: true, value };
        } catch (error) {
          lastError = error;
          const status = error instanceof ApiError ? error.status : undefined;
          const message = error instanceof Error ? error.message : String(error);
          if (status === 429) {
            this.#current++;
            if (++limited < this.#clients.length) continue; // try the other key first
            limited = 0;
            if (/PerDay|per day/i.test(message)) {
              this.#skip(model, nextDailyReset());
              this.#longBlocks.add(model);
              this.#log(`gemini: ${model} reached its daily limit; next model`);
              break;
            }
            this.#log(`gemini: ${model} per-minute limit, waiting ${delayMs / 1000}s`);
            await this.#wait(delayMs);
            delayMs = Math.min(delayMs * 2, 120_000);
            continue;
          }
          if (status === 400 || status === 403 || status === 404) {
            if (/API key|permission|not found|no longer available|not supported/i.test(message)) {
              this.#skip(model, Date.now() + 7 * 24 * 3_600_000);
              this.#longBlocks.add(model);
              this.#log(`gemini: ${model} is not available to this key; next model`);
              break;
            }
            return { ok: false, error, fatal: true }; // a real bad request
          }
          if (status === undefined || RETRYABLE.has(status)) {
            // A timeout already cost minutes: move on at once. Other errors get one retry.
            const timedOut = status === undefined || status === 504;
            if (timedOut || ++failures >= 2) {
              this.#skip(model, Date.now() + 10 * 60_000);
              this.#log(`gemini: ${model} is busy (${status ?? 'timeout'}); next model`);
              break;
            }
            await this.#wait(5_000);
            continue;
          }
          return { ok: false, error, fatal: true };
        }
      }
    }
    return { ok: false, error: lastError ?? new Error('no usable model'), fatal: false };
  }

  #usable(model: string): boolean {
    return (this.#skipUntil.get(model) ?? 0) < Date.now();
  }

  /** Skipped for more than an hour: daily limit reached or not available to this key. */
  #blockedLong(model: string): boolean {
    if (this.#usable(model)) return false;
    // Marked in this run (a daily limit can reset in less than an hour), or long from the file.
    return (
      this.#longBlocks.has(model) || (this.#skipUntil.get(model) ?? 0) > Date.now() + 3_600_000
    );
  }

  #skip(model: string, until: number) {
    this.#skipUntil.set(model, until);
    if (!this.#statusFile) return;
    try {
      mkdirSync(dirname(this.#statusFile), { recursive: true });
      writeFileSync(this.#statusFile, JSON.stringify(Object.fromEntries(this.#skipUntil), null, 2));
    } catch {
      // Remembering is an optimization; never fail a request because of it.
    }
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The SDK's own retries are turned off: our ladder decides what to retry, so one busy model
 * does not cost five slow attempts before the next model is tried.
 */
function defaultClient(apiKey: string, timeoutMs: number): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } },
  });
}

function describe(error: unknown): string {
  if (error instanceof ApiError) return `${error.status} ${error.message.slice(0, 200)}`;
  if (error instanceof Error && error.name === 'AbortError') return 'timed out';
  return error instanceof Error ? error.message.slice(0, 200) : String(error);
}

/** Free-tier daily quotas reset at midnight Pacific time (08:00 UTC in winter). */
export function nextDailyReset(now = new Date()): number {
  const reset = new Date(now);
  reset.setUTCHours(8, 0, 0, 0);
  if (reset.getTime() <= now.getTime()) reset.setUTCDate(reset.getUTCDate() + 1);
  return reset.getTime();
}

function loadStatus(file: string | undefined): Map<string, number> {
  if (!file || !existsSync(file)) return new Map();
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>;
    return new Map(Object.entries(data).filter(([, until]) => until > Date.now()));
  } catch {
    return new Map();
  }
}

function toGeminiPart(part: Part) {
  if ('text' in part) return { text: part.text };
  return {
    inlineData: {
      mimeType: part.file.mimeType,
      data: Buffer.from(part.file.data).toString('base64'),
    },
  };
}
