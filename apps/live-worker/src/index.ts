import { mintLiveToken } from '@game-learning/live/token';

/**
 * Free live-voice minutes. The app (main process) asks POST /token with its install id; the
 * Worker checks the daily limits and mints a short-lived Gemini Live token with its own key.
 * The player's voice never passes through here: the overlay connects to Google with the token.
 * The web demo asks too, from the browser: only the site's own origins get CORS headers.
 */

/** The part of Cloudflare KV this Worker uses. */
export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface Env {
  GEMINI_API_KEY: string;
  LIMITS: KvLike;
  ALLOWED_MODELS?: string;
  SESSIONS_PER_INSTALL?: string;
  SESSIONS_PER_IP?: string;
  SESSIONS_TOTAL?: string;
  SESSION_MINUTES?: string;
  /** Web pages allowed to ask from the browser (comma list of origins). */
  ALLOWED_ORIGINS?: string;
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
  const response = await answer(request, env, deps);
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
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

/** Today's counters. KV is not atomic; a few extra sessions on a busy day are fine. */
async function used(kv: KvLike, key: string): Promise<number> {
  return Number((await kv.get(key)) ?? 0) || 0;
}

async function answer(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/health') return json(200, { ok: true });
  if (url.pathname !== '/token' && url.pathname !== '/left') {
    return json(404, { error: 'Not found.' });
  }
  if (request.method !== 'POST') return json(405, { error: 'Use POST.' });
  if (!env.GEMINI_API_KEY) return json(503, { error: 'The free minutes are not set up yet.' });

  let body: { install?: unknown; model?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(400, { error: 'Send JSON.' });
  }
  const install = typeof body.install === 'string' ? body.install : '';
  if (!/^[\w-]{8,64}$/.test(install)) return json(400, { error: 'Missing install id.' });
  const allowed = (env.ALLOWED_MODELS ?? 'gemini-3.8-live')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const asked = typeof body.model === 'string' ? body.model.replace(/^models\//, '') : '';
  const model = allowed.includes(asked) ? asked : (allowed[0] ?? 'gemini-3.8-live');

  const now = deps.now?.() ?? Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const keys = {
    total: `total:${day}`,
    ip: `ip:${day}:${ip}`,
    install: `install:${day}:${install}`,
  };
  const [total, network, mine] = await Promise.all([
    used(env.LIMITS, keys.total),
    used(env.LIMITS, keys.ip),
    used(env.LIMITS, keys.install),
  ]);
  const perInstallLimit = number(env.SESSIONS_PER_INSTALL, 20);
  // How many are left today, without using one (the app's settings, the web demo).
  if (url.pathname === '/left') {
    const left = Math.max(
      0,
      Math.min(
        perInstallLimit - mine,
        number(env.SESSIONS_PER_IP, 60) - network,
        number(env.SESSIONS_TOTAL, 2000) - total,
      ),
    );
    return json(200, { sessionsLeftToday: left, perDay: perInstallLimit });
  }
  // The total first: when everyone's minutes are used up, say so plainly.
  if (total >= number(env.SESSIONS_TOTAL, 2000)) {
    return json(429, {
      error:
        'Today’s free minutes are used up for everyone. Try again tomorrow, or use your own free key.',
    });
  }
  if (network >= number(env.SESSIONS_PER_IP, 60)) {
    return json(429, {
      error:
        'Today’s free minutes for this network are used up. Try again tomorrow, or use your own free key.',
    });
  }
  const perInstall = perInstallLimit;
  if (mine >= perInstall) {
    return json(429, {
      error:
        'Your free minutes for today are used up. Try again tomorrow, or use your own free key.',
    });
  }
  // Counters disappear by themselves after two days.
  const ttl = { expirationTtl: 2 * 24 * 3600 };
  await Promise.all([
    env.LIMITS.put(keys.total, String(total + 1), ttl),
    env.LIMITS.put(keys.ip, String(network + 1), ttl),
    env.LIMITS.put(keys.install, String(mine + 1), ttl),
  ]);
  const left = perInstall - mine - 1;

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
      sessionsLeftToday: left,
    });
  } catch (error) {
    // Never pass Google's message on as is: it could mention the key.
    console.error(
      'token failed',
      error instanceof Error ? error.message.replace(/AIza[\w-]+/g, '[key]') : error,
    );
    return json(502, { error: 'The voice service is busy. Try again in a minute.' });
  }
}

export default {
  fetch: (request: Request, env: Env) => handle(request, env),
};
