import {
  normalizeRaceCode,
  RACE_PROTOCOL,
  RaceCode,
  RaceRulesPatch,
} from '@game-learning/protocol/race';
import { newRoomCode } from './codes.ts';
import type { CreateLimiter } from './limiter.ts';
import { LIMITS } from './limits.ts';
import type { RaceRoom } from './room.ts';

export { CreateLimiter } from './limiter.ts';
export { RaceRoom } from './room.ts';

/**
 * Online relay for the Study race (docs/STUDY-RACE.md).
 *
 *   GET  /health                      → { ok, protocol }
 *   POST /rooms   { rules? }          → { code }            (one Durable Object per room)
 *   GET  /rooms/<code>  (WebSocket)   → the room's Durable Object runs the shared room module
 *
 * The desktop app connects with Node `ws` and sends no Origin. Browsers always send one: only the
 * pages in ALLOWED_ORIGINS may use the relay from a browser.
 */
export interface Env {
  ROOMS: DurableObjectNamespace<RaceRoom>;
  LIMITER: DurableObjectNamespace<CreateLimiter>;
  /** Web pages that may use the relay from a browser (comma list of origins). */
  ALLOWED_ORIGINS?: string;
  /** Rooms one IP address may create per hour. */
  ROOMS_PER_IP_PER_HOUR?: string;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });

function allowedOrigin(origin: string, env: Env): boolean {
  return (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .includes(origin);
}

function cors(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

const number = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

export async function handle(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin && !allowedOrigin(origin, env)) {
    return json(403, { error: 'This page may not use the race relay.' });
  }
  const headers = cors(origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const response = await route(request, env);
  if (response.status === 101) return response;
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(headers)) out.headers.set(name, value);
  return out;
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/health') return json(200, { ok: true, protocol: RACE_PROTOCOL });
  if (url.pathname === '/rooms') {
    if (request.method !== 'POST') return json(405, { error: 'Use POST.' });
    return createRoom(request, env);
  }
  const match = /^\/rooms\/([^/]+)$/.exec(url.pathname);
  if (match) {
    if (request.method !== 'GET') return json(405, { error: 'Use GET with a WebSocket upgrade.' });
    return joinRoom(request, env, decodeURIComponent(match[1] ?? ''));
  }
  return json(404, { error: 'Not found.' });
}

async function createRoom(request: Request, env: Env): Promise<Response> {
  const text = await request.text();
  if (text.length > LIMITS.maxCreateBodyBytes) return json(413, { error: 'Body too big.' });
  let rules: RaceRulesPatch | undefined;
  if (text.trim()) {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json(400, { error: 'Send JSON.' });
    }
    const raw = (body as { rules?: unknown } | null)?.rules;
    if (raw !== undefined) {
      const parsed = RaceRulesPatch.safeParse(raw);
      if (!parsed.success) return json(400, { error: 'Bad rules.', issues: parsed.error.issues });
      rules = parsed.data;
    }
  }

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const limiter = env.LIMITER.get(env.LIMITER.idFromName(ip));
  const max = number(env.ROOMS_PER_IP_PER_HOUR, LIMITS.roomsPerIpPerHour);
  const { allowed, retryAfterMs } = await limiter.allow(max);
  if (!allowed) {
    return json(
      429,
      { error: 'Too many rooms from this network. Try again later.' },
      { 'retry-after': String(Math.ceil(retryAfterMs / 1000)) },
    );
  }

  // 25^6 ≈ 244 million codes: a clash is rare, so a few tries are plenty.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newRoomCode();
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    if (await room.create(code, rules)) return json(201, { code });
  }
  return json(503, { error: 'Could not find a free room code. Try again.' });
}

async function joinRoom(request: Request, env: Env, raw: string): Promise<Response> {
  const code = normalizeRaceCode(raw);
  if (!RaceCode.safeParse(code).success) return json(404, { error: 'No such room.' });
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return json(426, { error: 'Connect with a WebSocket.' });
  }
  const room = env.ROOMS.get(env.ROOMS.idFromName(code));
  return room.fetch(request);
}

export default { fetch: handle } satisfies ExportedHandler<Env>;
