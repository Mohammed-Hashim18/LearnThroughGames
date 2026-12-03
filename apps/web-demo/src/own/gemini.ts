import { z } from 'zod';

/**
 * A tiny Gemini client for the browser (the project's provider in packages/providers uses Node
 * APIs). It calls the REST `generateContent` endpoint directly with the visitor's own key, asks
 * for JSON that matches a schema, and walks down a ladder of fast models when one is busy or out
 * of quota, like the pipeline does. The key is sent only in the `x-goog-api-key` header, to
 * Google, and never appears in an error message.
 */

/**
 * Fast models first. The same ladder as the pipeline's `easy` one (DEFAULT_LADDERS.easy in
 * apps/pipeline/src/context.ts; a unit test keeps them in step).
 */
export const MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];

export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

export type ErrorCode =
  | 'no-key'
  | 'bad-key'
  | 'quota'
  | 'busy'
  | 'network'
  | 'bad-answer'
  | 'blocked'
  | 'too-short'
  | 'too-few'
  | 'cancelled';

/** A failure the page can explain to the visitor (the text is chosen by `code`). */
export class OwnPackError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'OwnPackError';
    this.code = code;
  }
}

export interface GeminiClientOptions {
  apiKey: string;
  /**
   * A judge code: the calls go to our Worker (`proxy`), which asks Gemini with the project's
   * key. `apiKey` is then not needed.
   */
  judge?: string;
  /** The Worker's address, for `judge`. */
  proxy?: string;
  models?: string[];
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Time limit for one call (default 60 s; flash models usually answer in under 15 s). */
  timeoutMs?: number;
  /**
   * Models to skip (timed out, out of daily quota, unavailable). Share one set between the calls
   * of one pack so a hanging model costs its time only once.
   */
  skip?: Set<string>;
  /** Passes over the model ladder when every model is busy (default 2). */
  rounds?: number;
  /** For tests: wait without real time passing. */
  wait?: (ms: number) => Promise<void>;
}

/** Waits `ms`, or stops early (as a cancel) when the visitor cancels. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new OwnPackError('cancelled'));
    });
  });
}

export interface JsonRequest<T> {
  system: string;
  text: string;
  /** The shape asked from the model (sent as its response schema). */
  schema: z.ZodType;
  /**
   * How the answer is checked (default: `schema`). A looser one lets the caller check items one
   * by one and drop only the bad ones.
   */
  accept?: z.ZodType<T>;
  temperature: number;
}

export interface JsonAnswer<T> {
  value: T;
  /** The model that answered. */
  model: string;
}

/** What went wrong with one model. */
type Failure = 'quota' | 'daily' | 'busy' | 'slow' | 'bad-answer' | 'unavailable';

export async function generateJson<T>(
  options: GeminiClientOptions,
  request: JsonRequest<T>,
): Promise<JsonAnswer<T>> {
  const apiKey = options.apiKey.trim();
  if (!apiKey && !options.judge) throw new OwnPackError('no-key');
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: request.system }] },
    contents: [{ role: 'user', parts: [{ text: request.text }] }],
    generationConfig: {
      temperature: request.temperature,
      responseMimeType: 'application/json',
      responseJsonSchema: jsonSchema(request.schema),
    },
  });
  const accept = request.accept ?? (request.schema as z.ZodType<T>);
  const wait = options.wait ?? ((ms: number) => sleep(ms, options.signal));
  const rounds = options.rounds ?? 2;
  const failures: Failure[] = [];

  const all = options.models ?? MODELS;
  const skip = options.skip ?? new Set<string>();

  for (let round = 1; round <= rounds; round++) {
    const before = failures.length;
    const usable = all.filter((m) => !skip.has(m));
    const ladder = usable.length > 0 ? usable : all.slice(-1);
    for (const model of ladder) {
      // Busy (503, 5xx) and a malformed answer each get one more try on the same model; then
      // the next model. A model that timed out, is out of daily quota or does not exist for
      // this key is skipped for the rest of this pack.
      let busy = 0;
      let malformed = 0;
      while (true) {
        if (options.signal?.aborted) throw new OwnPackError('cancelled');
        const outcome = await callOnce(doFetch, model, apiKey, body, options);
        if (outcome.kind === 'answer') {
          const parsed = parseAnswer(outcome.json, accept);
          if (parsed.ok) return { value: parsed.value, model };
          if (parsed.blocked) throw new OwnPackError('blocked');
          if (++malformed < 2) continue;
          failures.push('bad-answer');
          break;
        }
        if (outcome.failure === 'busy' && ++busy < 2) {
          await wait(2_000);
          continue;
        }
        if (['slow', 'daily', 'unavailable'].includes(outcome.failure)) skip.add(model);
        failures.push(outcome.failure);
        break;
      }
    }
    // Free models are often briefly overloaded: one more pass after a short pause, unless a
    // model sent something unusable or no model is left to try.
    const thisRound = failures.slice(before);
    const passing = thisRound.every((f) => f === 'busy' || f === 'quota' || f === 'slow');
    if (round < rounds && passing && all.some((m) => !skip.has(m))) await wait(5_000);
    else break;
  }
  // Every model failed: report the most useful reason.
  const quota = (f: Failure) => f === 'quota' || f === 'daily';
  if (failures.length > 0 && failures.every(quota)) throw new OwnPackError('quota');
  if (failures.includes('bad-answer')) throw new OwnPackError('bad-answer');
  if (failures.some(quota)) throw new OwnPackError('quota');
  throw new OwnPackError('busy');
}

type Outcome = { kind: 'answer'; json: unknown } | { kind: 'failure'; failure: Failure };

async function callOnce(
  doFetch: typeof fetch,
  model: string,
  apiKey: string,
  body: string,
  options: GeminiClientOptions,
): Promise<Outcome> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), options.timeoutMs ?? 60_000);
  const stop = () => timeout.abort();
  options.signal?.addEventListener('abort', stop);
  let response: Response;
  try {
    response = options.judge
      ? await doFetch(`${(options.proxy ?? '').replace(/\/$/, '')}/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: `{"judge":${JSON.stringify(options.judge)},"model":${JSON.stringify(model)},"request":${body}}`,
          signal: timeout.signal,
        })
      : await doFetch(`${GEMINI_URL}/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body,
          signal: timeout.signal,
        });
  } catch {
    if (options.signal?.aborted) throw new OwnPackError('cancelled');
    // Too slow: that already cost a minute, so move on at once (no retry on this model).
    if (timeout.signal.aborted) return { kind: 'failure', failure: 'slow' };
    // The request never reached Google (offline, blocked by an extension or a firewall).
    throw new OwnPackError('network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', stop);
  }

  if (response.ok) {
    try {
      return { kind: 'answer', json: await response.json() };
    } catch {
      return { kind: 'failure', failure: 'bad-answer' };
    }
  }
  const message = await errorMessage(response);
  const { status } = response;
  if (status === 401 || status === 403) throw new OwnPackError('bad-key', String(status));
  if (status === 400 && /api key|api_key/i.test(message)) {
    throw new OwnPackError('bad-key', String(status));
  }
  if (status === 429) {
    return { kind: 'failure', failure: /PerDay|per day/i.test(message) ? 'daily' : 'quota' };
  }
  if (status === 400 || status === 404) return { kind: 'failure', failure: 'unavailable' };
  return { kind: 'failure', failure: 'busy' }; // 408, 5xx
}

/** Google's error text, for deciding what happened. Never shown and never holds the key. */
async function errorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      error?: { message?: string; status?: string; details?: { reason?: string }[] };
    };
    const reasons = data.error?.details?.map((d) => d.reason ?? '').join(' ') ?? '';
    return `${data.error?.status ?? ''} ${data.error?.message ?? ''} ${reasons}`;
  } catch {
    return '';
  }
}

const GeminiResponse = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(
              z.object({ text: z.string().optional(), thought: z.boolean().optional() }),
            ),
          })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
});

/** The JSON inside a generateContent answer, checked against the schema. */
export function parseAnswer<T>(
  json: unknown,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; blocked: boolean } {
  const response = GeminiResponse.safeParse(json);
  if (!response.success) return { ok: false, blocked: false };
  if (response.data.promptFeedback?.blockReason) return { ok: false, blocked: true };
  const candidate = response.data.candidates?.[0];
  if (candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'PROHIBITED_CONTENT') {
    return { ok: false, blocked: true };
  }
  const text = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('');
  try {
    const value = schema.safeParse(JSON.parse(stripFences(text)));
    return value.success ? { ok: true, value: value.data } : { ok: false, blocked: false };
  } catch {
    return { ok: false, blocked: false };
  }
}

/** Some models wrap JSON in ```json fences even when asked for JSON only. */
function stripFences(text: string): string {
  const match = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
  return match?.[1] ?? text;
}

/** The schema as JSON Schema, the way the pipeline's Gemini provider sends it. */
export function jsonSchema(schema: z.ZodType): unknown {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { target: 'draft-2020-12' }) as Record<
    string,
    unknown
  >;
  return rest;
}
