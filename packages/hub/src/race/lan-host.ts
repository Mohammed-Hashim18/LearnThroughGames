import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createRoom, type Outgoing, type Room } from '@game-learning/core/race';
import type { RaceRulesPatch } from '@game-learning/protocol/race';
import { type WebSocket, WebSocketServer } from 'ws';
import { RACE_LAN_PORT, raceAddressAllowed, secureRoomCode } from './net.ts';

/**
 * "Host on this network": a Study race room inside this hub (docs/STUDY-RACE.md).
 *
 * Security (modelled on the phone gateway):
 * - Off until the player hosts a race; stops when they leave it.
 * - Only home-network addresses (10/8, 172.16/12, 192.168/16, 169.254/16), this PC, and VPN
 *   addresses in 100.64/10 (Tailscale) may connect; `allowAny` (setting raceLanAllowAny) for
 *   other VPNs.
 * - The room code is in the address (/rooms/<CODE>); a wrong code is refused before the
 *   WebSocket opens, and an address that keeps guessing is refused for a while.
 * - No browser pages: a request with an Origin header is refused (hubs send none).
 * - Small messages only, a few per second, at most 8 connections. Each player gets their own
 *   rejoin token from the room. The room sees names and counts, never questions or answers.
 */
export interface RaceLanHostOptions {
  /** Default 47476 (setting raceLanPort). 0 picks a free port (tests). */
  port?: number;
  /** Interface to listen on; default all (friends connect through the Wi-Fi or VPN address). */
  host?: string;
  allowAny?: boolean;
  /** The host's rules (the room's defaults until race.start). */
  rules?: RaceRulesPatch;
  /** Random number in [0, 1) for dealing cards (tests pass a fixed one). */
  random?: () => number;
  /** Default: a secure random code. */
  code?: string;
  log?: (message: string) => void;
  /** Room clock; default Date.now. */
  now?: () => number;
  /** Tick interval in ms (default 500). */
  tickMs?: number;
}

const MAX_CONNECTIONS = 8;
const MAX_PAYLOAD = 16 * 1024;
const RATE_WINDOW_MS = 5_000;
const RATE_MAX = 40;
const GUESS_WINDOW_MS = 60_000;
const GUESS_MAX = 10;

export class RaceLanHost {
  readonly code: string;
  readonly room: Room;
  readonly #options: RaceLanHostOptions;
  readonly #log: (message: string) => void;
  readonly #now: () => number;
  readonly #sockets = new Map<string, WebSocket>();
  readonly #guesses = new Map<string, number[]>();
  #http: Server | undefined;
  #ws: WebSocketServer | undefined;
  #ticker: ReturnType<typeof setInterval> | undefined;
  #nextConn = 0;

  constructor(options: RaceLanHostOptions = {}) {
    this.#options = options;
    this.#log = options.log ?? (() => {});
    this.#now = options.now ?? Date.now;
    this.code = options.code ?? secureRoomCode();
    this.room = createRoom(
      this.code,
      options.rules,
      options.random ? { random: options.random } : {},
    );
  }

  get running(): boolean {
    return this.#http !== undefined;
  }

  get port(): number {
    const address = this.#http?.address();
    if (!address || typeof address === 'string') throw new Error('Race host is not running');
    return address.port;
  }

  async start(): Promise<void> {
    if (this.#http) return;
    const http = createServer((req, res) => {
      res.writeHead(req.socket.remoteAddress && this.#allowed(req) ? 404 : 403).end();
    });
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(this.#options.port ?? RACE_LAN_PORT, this.#options.host ?? '0.0.0.0', () => {
        http.off('error', reject);
        resolve();
      });
    });
    const ws = new WebSocketServer({
      server: http,
      maxPayload: MAX_PAYLOAD,
      verifyClient: ({ req }: { req: IncomingMessage }, done) => {
        const verdict = this.#verify(req);
        if (verdict !== 200) this.#log(`race: refused ${req.socket.remoteAddress} (${verdict})`);
        done(verdict === 200, verdict, verdict === 404 ? 'No such room' : 'Forbidden');
      },
    });
    ws.on('error', (error) => this.#log(`race: server error: ${String(error)}`));
    ws.on('connection', (socket) => this.#accept(socket));
    this.#http = http;
    this.#ws = ws;
    this.#ticker = setInterval(
      () => this.#send(this.room.tick(this.#now())),
      this.#options.tickMs ?? 500,
    );
    this.#ticker.unref?.();
    this.#log(`race: hosting room ${this.code} on port ${this.port}`);
  }

  async stop(): Promise<void> {
    if (this.#ticker) clearInterval(this.#ticker);
    for (const socket of this.#sockets.values()) socket.close(1001, 'room closed');
    await new Promise<void>((resolve) => (this.#ws ? this.#ws.close(() => resolve()) : resolve()));
    await new Promise<void>((resolve) =>
      this.#http ? this.#http.close(() => resolve()) : resolve(),
    );
    this.#http = undefined;
    this.#ws = undefined;
    this.#log(`race: room ${this.code} closed`);
  }

  #allowed(req: IncomingMessage): boolean {
    return raceAddressAllowed(req.socket.remoteAddress, this.#options.allowAny === true);
  }

  /** 200, or the HTTP status that refuses the connection. */
  #verify(req: IncomingMessage): number {
    if (!this.#allowed(req)) return 403;
    if (req.headers.origin) return 403;
    const ip = req.socket.remoteAddress ?? '';
    const now = this.#now();
    const recent = (this.#guesses.get(ip) ?? []).filter((t) => now - t < GUESS_WINDOW_MS);
    if (recent.length >= GUESS_MAX) return 429;
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const code = /^\/rooms\/([A-Za-z0-9]+)\/?$/.exec(path)?.[1]?.toUpperCase();
    if (code !== this.code) {
      this.#guesses.set(ip, [...recent, now]);
      return 404;
    }
    if (this.#sockets.size >= MAX_CONNECTIONS) return 503;
    return 200;
  }

  #accept(socket: WebSocket) {
    const conn = `c${++this.#nextConn}`;
    this.#sockets.set(conn, socket);
    let stamps: number[] = [];
    socket.on('message', (raw, isBinary) => {
      const now = this.#now();
      stamps = stamps.filter((t) => now - t < RATE_WINDOW_MS);
      stamps.push(now);
      if (stamps.length > RATE_MAX) {
        socket.close(1008, 'too many messages');
        return;
      }
      if (isBinary) return;
      this.#send(this.room.handle(conn, String(raw), now));
    });
    socket.on('close', () => {
      this.#sockets.delete(conn);
      this.#send(this.room.disconnect(conn, this.#now()));
    });
    socket.on('error', () => socket.close());
  }

  #send(out: Outgoing[]) {
    for (const { to, msg } of out) {
      const socket = this.#sockets.get(to);
      if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    }
  }
}
