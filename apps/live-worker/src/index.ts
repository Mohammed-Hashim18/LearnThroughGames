import { mintLiveToken } from '@game-learning/live/token';

/**
 * Free live-voice minutes. The app (main process) asks POST /token with its install id; the
 * Worker checks the daily limits and mints a short-lived Gemini Live token with its own key.
 * The player's voice never passes through here: the overlay connects to Google with the token.
 * The web demo asks too, from the browser: only the site's own origins get CORS headers.
 */

/** The part of a Durable Object's storage the counters use. */
export interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  deleteAll(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  getAlarm(): Promise<number | null>;
}

/** The part of a Durable Object namespace binding this Worker uses. */
export interface LimitsNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

export interface Env {
  GEMINI_API_KEY: string;
  /** One DailyLimits object per day (UTC) holds that day's counters. */
  DAY_LIMITS: LimitsNamespace;
  ALLOWED_MODELS?: string;
  SESSIONS_PER_INSTALL?: string;
  SESSIONS_PER_IP?: string;
  SESSIONS_TOTAL?: string;
  SESSION_MINUTES?: string;
  /** Web pages allowed to ask from the browser (comma list of origins). */
  ALLOWED_ORIGINS?: string;
  /**
   * Judge codes (a secret, comma list): a valid code gets its own, much larger daily voice
   * allowance and may make packs with the owner's key through /generate.
   */
  JUDGE_CODES?: string;
  /** Voice sessions a day for each judge code. */
  JUDGE_SESSIONS?: string;
  /** Pack-making calls (/generate) a day for each judge code. */
  JUDGE_GENERATE?: string;
  /** Text models /generate may call (comma list). */
  TEXT_MODELS?: string;
}

const DEFAULT_TEXT_MODELS = 'gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite';
/** Notes plus prompt for one /generate call: plenty for a chapter, small enough to be cheap. */
const MAX_GENERATE_BYTES = 300_000;

/** Which judge code this is (its place in the list), or -1. Codes are at least 8 characters. */
export function judgeIndex(env: Env, code: unknown): number {
  if (typeof code !== 'string' || code.length < 8 || code.length > 64) return -1;
  const codes = (env.JUDGE_CODES ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c.length >= 8);
  // Compare every code fully, so the time taken does not tell how close a guess was.
  let found = -1;
  codes.forEach((c, i) => {
    let diff = c.length ^ code.length;
    for (let j = 0; j < Math.max(c.length, code.length); j++) {
      diff |= (c.charCodeAt(j) || 0) ^ (code.charCodeAt(j) || 0);
    }
    if (diff === 0) found = i;
  });
  return found;
}

export interface Deps {
  fetch?: typeof fetch;
  now?: () => number;
}

const DEFAULT_ORIGINS = 'https://mohammed-hashim18.github.io';

/** Local development (vite dev and preview) on any port. */
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

/** CORS headers for an allowed web page; none for others (and for the app, which sends no Origin). */
function cors(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  if (!origin) return {};
  const allowed = (env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS).split(',').map((o) => o.trim());
  if (!allowed.includes(origin) && !LOCAL.test(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

export async function handle(request: Request, env: Env, deps: Deps = {}): Promise<Response> {
  const headers = cors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: Object.keys(headers).length > 0 ? 204 : 403, headers });
  }
  // A page on another site may not use the free minutes through its visitors' browsers (the app
  // itself sends no Origin). JSON only, so a browser always asks first (CORS preflight).
  const foreign = request.headers.get('origin') !== null && Object.keys(headers).length === 0;
  const notJson = !(request.headers.get('content-type') ?? '').includes('application/json');
  if (request.method === 'POST' && (foreign || notJson)) {
    return json(foreign ? 403 : 415, { error: foreign ? 'Not allowed.' : 'Send JSON.' });
  }
  let response: Response;
  try {
    response = await answer(request, env, deps);
  } catch (error) {
    // The counters could not be reached (Cloudflare trouble): say so instead of a bare 500.
    console.error('request failed', error instanceof Error ? error.message : error);
    response = json(503, { error: 'The voice service is busy. Try again in a minute.' });
  }
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

/**
 * The network to count: an IPv4 address, or the /64 block of an IPv6 one (a home connection
 * gets a whole /64 and could change address on every request).
 */
export function networkOf(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.split('::');
  const groups = head.split(':').filter(Boolean);
  // "2001:db8::1" leaves out zero groups: fill them in up to four.
  if (tail !== undefined) while (groups.length < 4) groups.push('0');
  return `${groups.slice(0, 4).join(':')}::/64`;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const number = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** A day's limits and the counters one request touches. */
interface CountRequest {
  op: 'peek' | 'take' | 'give-back';
  network: string;
  install: string;
  limits: { install: number; network: number; total: number };
}

type CountReply =
  | { ok: true; left: number }
  | { ok: false; limit: 'total' | 'network' | 'install'; left: 0 };

/**
 * One day's counters, in a Durable Object: it handles one request at a time, so checking the
 * limits and counting a session happen in one step (many requests at once cannot all slip
 * under a limit, as they could with KV). Everything is deleted two days later.
 */
export class DailyLimits {
  readonly #storage: StorageLike;

  constructor(state: { storage: StorageLike }, _env?: unknown) {
    this.#storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    return Response.json(await this.count((await request.json()) as CountRequest));
  }

  async count(ask: CountRequest): Promise<CountReply> {
    const keys = {
      total: 'total',
      network: `ip:${ask.network}`,
      install: `install:${ask.install}`,
    };
    const [total = 0, network = 0, mine = 0] = await Promise.all([
      this.#storage.get<number>(keys.total),
      this.#storage.get<number>(keys.network),
      this.#storage.get<number>(keys.install),
    ]);
    const left = Math.max(
      0,
      Math.min(ask.limits.install - mine, ask.limits.network - network, ask.limits.total - total),
    );
    if (ask.op === 'peek') return { ok: true, left };
    if (ask.op === 'give-back') {
      await Promise.all([
        this.#storage.put(keys.total, Math.max(0, total - 1)),
        this.#storage.put(keys.network, Math.max(0, network - 1)),
        this.#storage.put(keys.install, Math.max(0, mine - 1)),
      ]);
      return { ok: true, left: left + 1 };
    }
    // The total first: when everyone's minutes are used up, say so plainly.
    if (total >= ask.limits.total) return { ok: false, limit: 'total', left: 0 };
    if (network >= ask.limits.network) return { ok: false, limit: 'network', left: 0 };
    if (mine >= ask.limits.install) return { ok: false, limit: 'install', left: 0 };
    await Promise.all([
      this.#storage.put(keys.total, total + 1),
      this.#storage.put(keys.network, network + 1),
      this.#storage.put(keys.install, mine + 1),
    ]);
    if ((await this.#storage.getAlarm()) === null) {
      await this.#storage.setAlarm(Date.now() + 2 * 24 * 3600 * 1000);
    }
    return { ok: true, left: ask.limits.install - mine - 1 };
  }

  /** Two days later: the day is over, forget it. */
  async alarm(): Promise<void> {
    await this.#storage.deleteAll();
  }
}

const USED_UP: Record<'total' | 'network' | 'install', string> = {
  total:
    'Today’s free minutes are used up for everyone. Try again tomorrow, or use your own free key.',
  network:
    'Today’s free minutes for this network are used up. Try again tomorrow, or use your own free key.',
  install: 'Your free minutes for today are used up. Try again tomorrow, or use your own free key.',
};

async function answer(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/health') return json(200, { ok: true });
  if (!['/token', '/left', '/judge', '/generate'].includes(url.pathname)) {
    return json(404, { error: 'Not found.' });
  }
  if (request.method !== 'POST') return json(405, { error: 'Use POST.' });
  if (!env.GEMINI_API_KEY) return json(503, { error: 'The free minutes are not set up yet.' });

  let body: { install?: unknown; model?: unknown; judge?: unknown; request?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(400, { error: 'Send JSON.' });
  }
  const judge = judgeIndex(env, body.judge);
  if (url.pathname === '/judge') {
    return judge >= 0 ? json(200, { ok: true }) : json(403, { error: 'Unknown judge code.' });
  }
  if (url.pathname === '/generate') return generate(env, deps, judge, body);
  // A judge's sessions are counted on the code, not the browser or the network.
  const install =
    judge >= 0 ? `judge-code-${judge}` : typeof body.install === 'string' ? body.install : '';
  if (!/^[\w-]{8,64}$/.test(install)) return json(400, { error: 'Missing install id.' });
  const allowed = (env.ALLOWED_MODELS ?? 'gemini-4-live,gemini-3.8-live')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const asked = typeof body.model === 'string' ? body.model.replace(/^models\//, '') : '';
  const model = allowed.includes(asked) ? asked : (allowed[0] ?? 'gemini-4-live');

  const now = deps.now?.() ?? Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const counters = env.DAY_LIMITS.get(env.DAY_LIMITS.idFromName(day));
  const ask = async (op: CountRequest['op']): Promise<CountReply> => {
    const body: CountRequest = {
      op,
      network: networkOf(request.headers.get('cf-connecting-ip') ?? 'unknown'),
      install,
      limits:
        judge >= 0
          ? { install: number(env.JUDGE_SESSIONS, 200), network: 1e9, total: 1e9 }
          : {
              install: number(env.SESSIONS_PER_INSTALL, 20),
              network: number(env.SESSIONS_PER_IP, 60),
              total: number(env.SESSIONS_TOTAL, 2000),
            },
    };
    const reply = await counters.fetch(
      new Request('https://limits/count', { method: 'POST', body: JSON.stringify(body) }),
    );
    return (await reply.json()) as CountReply;
  };
  const perDay =
    judge >= 0 ? number(env.JUDGE_SESSIONS, 200) : number(env.SESSIONS_PER_INSTALL, 20);
  // How many are left today, without using one (the app's settings, the web demo).
  if (url.pathname === '/left') {
    return json(200, { sessionsLeftToday: (await ask('peek')).left, perDay });
  }
  const taken = await ask('take');
  if (!taken.ok) return json(429, { error: USED_UP[taken.limit] });

  try {
    const token = await mintLiveToken({
      apiKey: env.GEMINI_API_KEY,
      model,
      sessionMinutes: number(env.SESSION_MINUTES, 10),
      now: () => now,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    });
    return json(200, {
      token: token.token,
      model: token.model,
      expiresAt: token.expiresAt,
      sessionsLeftToday: taken.left,
    });
  } catch (error) {
    // A failure at Google costs nobody a session.
    await ask('give-back').catch(() => undefined);
    // Never pass Google's message on as is: it could mention the key.
    console.error(
      'token failed',
      error instanceof Error ? error.message.replace(/AIza[\w-]+/g, '[key]') : error,
    );
    return json(502, { error: 'The voice service is busy. Try again in a minute.' });
  }
}

/**
 * Pack making for judges: the web demo sends the generateContent body it would send to Google
 * with a visitor's key; this sends it with the owner's key and passes Google's answer back
 * (status and JSON, with anything that looks like a key removed).
 */
async function generate(
  env: Env,
  deps: Deps,
  judge: number,
  body: { model?: unknown; request?: unknown },
): Promise<Response> {
  if (judge < 0) return json(403, { error: 'Unknown judge code.' });
  const models = (env.TEXT_MODELS ?? DEFAULT_TEXT_MODELS).split(',').map((m) => m.trim());
  const model = typeof body.model === 'string' ? body.model : '';
  if (!models.includes(model)) return json(400, { error: 'Model not allowed.' });
  const request = JSON.stringify(body.request ?? null);
  if (!body.request || typeof body.request !== 'object' || request.length > MAX_GENERATE_BYTES) {
    return json(400, { error: 'Bad request.' });
  }
  const now = deps.now?.() ?? Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  // Its own counters, so pack making never uses up the voice sessions of the day.
  const counters = env.DAY_LIMITS.get(env.DAY_LIMITS.idFromName(`${day}-generate`));
  const count: CountRequest = {
    op: 'take',
    network: 'generate',
    install: `judge-gen-${judge}`,
    limits: { install: number(env.JUDGE_GENERATE, 300), network: 1e9, total: 1e9 },
  };
  const reply = (await (
    await counters.fetch(
      new Request('https://limits/count', { method: 'POST', body: JSON.stringify(count) }),
    )
  ).json()) as CountReply;
  if (!reply.ok) return json(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'per day' } });
  const doFetch = deps.fetch ?? fetch;
  const google = await doFetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: request,
    },
  );
  const text = (await google.text()).replace(/AIza[\w-]+/g, '[key]');
  return new Response(text, {
    status: google.status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export default {
  fetch: (request: Request, env: Env) => handle(request, env),
};
