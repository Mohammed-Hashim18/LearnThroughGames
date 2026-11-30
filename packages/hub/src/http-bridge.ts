import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  type ErrorMessage,
  GameHello,
  GameToHub,
  type HubToClient,
  type HubToGame,
  PROTOCOL_VERSION,
} from '@game-learning/protocol';

/**
 * HTTP bridge for games that cannot open a WebSocket (e.g. Luanti mods, which only get an HTTP
 * client). The game says hello once, then sends messages with POST and fetches what the hub has
 * for it with GET /game/poll. Each game gets the same engine code paths as a WebSocket game:
 * the hub only sees another kind of link. See docs/PROTOCOL.md ("HTTP bridge").
 *
 *   POST /game/hello          body: the game's hello (with the token)  → welcome + queued messages
 *   GET  /game/poll                                                     → queued messages (cleared)
 *   POST /game/event          body: an "event"
 *   POST /game/answer         body: "answer", "dismiss", "hint.request", "lesson.done", "break.skip"
 *   POST /game/effect-result  body: an "effect.result"
 *   POST /game/message        body: any game message (also "settings.set")
 *   POST /game/bye            ends the session at once
 *
 * Every request after hello carries `Authorization: Bearer <token>` and
 * `X-Game-Learning-Session: <sessionId from welcome>`. Every reply is `{ "messages": [...] }`
 * (errors too, with an "error" message and a 4xx status). A session that has not been heard from
 * for `timeoutMs` (default 10 s) counts as disconnected, like a closed socket.
 */

/** What the bridge needs from the hub. */
export interface BridgeHost {
  token: string;
  allowedOrigins: ReadonlySet<string>;
  /** Adds the game like a WebSocket game; `send` queues for the next poll. */
  connect(
    hello: GameHello,
    link: { send(message: HubToClient | HubToGame): void; close(): void },
  ): BridgeGame;
  log(message: string): void;
}

export interface BridgeGame {
  /** A validated game message, handled exactly like one from a socket. */
  message(data: GameToHub): void;
  disconnect(): void;
}

export interface BridgeOptions {
  /** No request for this long: the game counts as gone. Default 10 s. */
  timeoutMs?: number;
  /** Largest request body. Default 64 KiB (the WebSocket limit). */
  maxBodyBytes?: number;
  /** Messages kept for a game that does not poll; older ones are dropped. Default 200. */
  maxQueue?: number;
}

type Outgoing = HubToClient | HubToGame;

interface Session {
  id: string;
  integrationId: string;
  queue: Outgoing[];
  game: BridgeGame;
  timer: ReturnType<typeof setTimeout> | undefined;
  closed: boolean;
}

/** Which messages each route accepts. */
const ROUTES: Record<string, readonly GameToHub['type'][]> = {
  '/game/event': ['event'],
  '/game/effect-result': ['effect.result'],
  '/game/answer': ['answer', 'dismiss', 'hint.request', 'lesson.done', 'break.skip'],
  '/game/message': [
    'event',
    'effect.result',
    'answer',
    'dismiss',
    'hint.request',
    'lesson.done',
    'break.skip',
    'settings.set',
  ],
};

export const SESSION_HEADER = 'x-game-learning-session';

export class HttpGameBridge {
  readonly #host: BridgeHost;
  readonly #timeoutMs: number;
  readonly #maxBody: number;
  readonly #maxQueue: number;
  readonly #sessions = new Map<string, Session>();

  constructor(host: BridgeHost, options: BridgeOptions = {}) {
    this.#host = host;
    this.#timeoutMs = options.timeoutMs ?? 10_000;
    this.#maxBody = options.maxBodyBytes ?? 64 * 1024;
    this.#maxQueue = options.maxQueue ?? 200;
  }

  /** Number of games connected over HTTP. */
  get sessions(): number {
    return this.#sessions.size;
  }

  static handles(pathname: string): boolean {
    return pathname.startsWith('/game/');
  }

  /** Ends every session (the hub is stopping). */
  closeAll(): void {
    for (const session of [...this.#sessions.values()]) this.#end(session);
  }

  handle(req: IncomingMessage, res: ServerResponse): void {
    void this.#handle(req, res).catch((error) => {
      this.#host.log(`hub: http game bridge error: ${String(error)}`);
      if (!res.headersSent) reply(res, 500, [errorMessage('internal', 'Internal error')]);
    });
  }

  async #handle(req: IncomingMessage, res: ServerResponse) {
    // This computer only, even when the hub listens on the home network for phones.
    if (!isLoopback(req.socket.remoteAddress)) {
      return reply(res, 403, [errorMessage('unauthorized', 'Only from this computer')]);
    }
    // Web pages may not drive a game session (mods send no Origin).
    const origin = req.headers.origin;
    if (origin && !this.#host.allowedOrigins.has(origin)) {
      return reply(res, 403, [errorMessage('unauthorized', 'Origin not allowed')]);
    }
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;

    if (path === '/game/hello') {
      if (req.method !== 'POST') return reply(res, 405, [badMessage('Use POST')]);
      const body = await this.#readJson(req, res);
      if (body === NO_BODY) return;
      return this.#hello(body, res);
    }

    const allowed = ROUTES[path];
    if (!allowed && path !== '/game/poll' && path !== '/game/bye') {
      return reply(res, 404, [badMessage('Unknown route')]);
    }
    if (!sameToken(bearer(req.headers.authorization), this.#host.token)) {
      return reply(res, 401, [errorMessage('unauthorized', 'Wrong token')]);
    }
    const sessionId = req.headers[SESSION_HEADER];
    const session = typeof sessionId === 'string' ? this.#sessions.get(sessionId) : undefined;
    if (!session) {
      // The hub restarted or the session timed out: the game says hello again.
      return reply(res, 404, [errorMessage('unauthorized', 'Unknown session: say hello again')]);
    }

    if (path === '/game/poll') {
      if (req.method !== 'GET') return reply(res, 405, [badMessage('Use GET')]);
      this.#touch(session);
      return reply(res, 200, this.#drain(session));
    }
    if (req.method !== 'POST') return reply(res, 405, [badMessage('Use POST')]);
    if (path === '/game/bye') {
      this.#end(session);
      return reply(res, 200, []);
    }
    const body = await this.#readJson(req, res);
    if (body === NO_BODY) return;
    this.#touch(session);
    const message = GameToHub.safeParse(body);
    if (!message.success) return reply(res, 400, [badMessage(message.error.message)]);
    if (!allowed?.includes(message.data.type)) {
      return reply(res, 400, [badMessage(`"${message.data.type}" does not belong on ${path}`)]);
    }
    session.game.message(message.data);
    // Whatever the message caused for this game (feedback, an effect…) comes back at once.
    reply(res, 200, this.#drain(session));
  }

  #hello(body: unknown, res: ServerResponse) {
    const hello = GameHello.safeParse(body);
    if (!hello.success) {
      return reply(res, 400, [badMessage('The body must be a game "hello"')]);
    }
    if (!sameToken(hello.data.token, this.#host.token)) {
      this.#host.log('hub: rejected an http game: Wrong token');
      return reply(res, 401, [errorMessage('unauthorized', 'Wrong token')]);
    }
    if (hello.data.protocol.split('.')[0] !== PROTOCOL_VERSION) {
      return reply(res, 400, [
        errorMessage('unsupported-protocol', `Hub speaks protocol ${PROTOCOL_VERSION}`),
      ]);
    }
    // The same game saying hello again (mod reloaded, world rejoined): the old session ends.
    for (const old of [...this.#sessions.values()]) {
      if (old.integrationId === hello.data.integration.id) this.#end(old);
    }
    const session: Session = {
      id: randomUUID(),
      integrationId: hello.data.integration.id,
      queue: [],
      // Set right below; `connect` may already queue messages (e.g. settings).
      game: undefined as unknown as BridgeGame,
      timer: undefined,
      closed: false,
    };
    session.queue.push({ type: 'welcome', protocol: PROTOCOL_VERSION, sessionId: session.id });
    this.#sessions.set(session.id, session);
    session.game = this.#host.connect(hello.data, {
      send: (message) => this.#enqueue(session, message),
      close: () => this.#end(session),
    });
    this.#touch(session);
    reply(res, 200, this.#drain(session));
  }

  #enqueue(session: Session, message: Outgoing) {
    if (session.closed) return;
    session.queue.push(message);
    if (session.queue.length > this.#maxQueue)
      session.queue.splice(0, session.queue.length - this.#maxQueue);
  }

  #drain(session: Session): Outgoing[] {
    return session.queue.splice(0);
  }

  #touch(session: Session) {
    if (session.timer) clearTimeout(session.timer);
    session.timer = setTimeout(() => {
      this.#host.log(`hub: http game ${session.integrationId} stopped polling`);
      this.#end(session);
    }, this.#timeoutMs);
    session.timer.unref?.();
  }

  #end(session: Session) {
    if (session.closed) return;
    session.closed = true;
    if (session.timer) clearTimeout(session.timer);
    this.#sessions.delete(session.id);
    session.queue.length = 0;
    session.game?.disconnect();
  }

  /** The parsed JSON body, or NO_BODY after replying with an error. */
  async #readJson(req: IncomingMessage, res: ServerResponse): Promise<unknown> {
    // JSON only: a browser cannot send it to another site without asking first (CORS preflight).
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      reply(res, 415, [badMessage('Send Content-Type: application/json')]);
      return NO_BODY;
    }
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > this.#maxBody) {
      reply(res, 413, [badMessage('Body too large')]);
      req.resume();
      return NO_BODY;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > this.#maxBody) {
        reply(res, 413, [badMessage('Body too large')]);
        req.resume();
        return NO_BODY;
      }
      chunks.push(chunk as Buffer);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      reply(res, 400, [badMessage('Body is not JSON')]);
      return NO_BODY;
    }
  }
}

const NO_BODY = Symbol('no body');

function reply(res: ServerResponse, status: number, messages: Outgoing[]) {
  const body = JSON.stringify({ messages });
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function errorMessage(code: ErrorMessage['code'], message: string): ErrorMessage {
  return { type: 'error', code, message };
}

function badMessage(detail: string): ErrorMessage {
  return errorMessage('bad-message', detail.slice(0, 500));
}

function bearer(header: string | undefined): string {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? '';
}

function isLoopback(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/** Compares tokens in constant time. */
export function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
