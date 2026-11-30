import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { Hello, type HubToClient, PROTOCOL_VERSION } from '@game-learning/protocol';
import { configDir } from '@game-learning/protocol/discovery';
import { type WebSocket, WebSocketServer } from 'ws';
import { PHONE_PAGE, PHONE_SCRIPT } from './phone-page.ts';
import type { Hub } from './server.ts';

/**
 * Lets phones on the home network act as answer pads (docs/PLATFORMS.md, ADR 0007).
 *
 * Security:
 * - Off until the player asks ("Connect a phone…"), or a phone was paired before.
 * - Pairing: a one-time code (in a QR code) valid 5 minutes gives the phone its own token.
 *   The hub's main token never leaves the PC.
 * - Phones are screens only: they see and answer questions; they cannot act as a game.
 * - Only private network addresses (home Wi-Fi) are accepted.
 * - Plain HTTP: fine on a home network; do not use on public Wi-Fi.
 */
export interface PhoneGatewayOptions {
  hub: Hub;
  /** Default 47475. */
  port?: number;
  /** Interface to listen on; default all (phones connect through the Wi-Fi address). */
  host?: string;
  /** Where paired phones are remembered; default <config>/devices.json. `false` = memory only. */
  devicesFile?: string | false;
  log?: (message: string) => void;
  /** The clock (tests). */
  now?: () => number;
}

interface Device {
  token: string;
  name: string;
  pairedAt: string;
  /** When it last connected (ISO); a phone not used for PHONE_UNUSED_MS is forgotten. */
  lastSeen?: string;
}

/** A paired phone that has not connected for 30 days is forgotten (an old or lost phone). */
export const PHONE_UNUSED_MS = 30 * 24 * 60 * 60_000;

const PAIRING_MS = 5 * 60_000;
const HELLO_TIMEOUT_MS = 5_000;

export class PhoneGateway {
  readonly #options: PhoneGatewayOptions;
  readonly #log: (message: string) => void;
  readonly #codes = new Map<string, number>();
  #devices: Device[];
  #http: Server | undefined;
  #ws: WebSocketServer | undefined;
  readonly #sockets = new Set<WebSocket>();

  constructor(options: PhoneGatewayOptions) {
    this.#options = options;
    this.#log = options.log ?? (() => {});
    this.#devices = this.#loadDevices();
  }

  get running(): boolean {
    return this.#http !== undefined;
  }

  get pairedPhones(): number {
    this.#forgetUnused();
    return this.#devices.length;
  }

  get port(): number {
    const address = this.#http?.address();
    if (!address || typeof address === 'string') throw new Error('Phone gateway is not running');
    return address.port;
  }

  async start(): Promise<void> {
    if (this.#http) return;
    const http = createServer((req, res) => this.#serveHttp(req, res));
    // Listen before attaching ws (see Hub.start): a busy port must reject here, not throw.
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(this.#options.port ?? 47475, this.#options.host ?? '0.0.0.0', () => {
        http.off('error', reject);
        resolve();
      });
    });
    const ws = new WebSocketServer({
      server: http,
      maxPayload: 64 * 1024,
      verifyClient: ({ req }: { req: IncomingMessage }) => isPrivate(req.socket.remoteAddress),
    });
    ws.on('error', (error) => this.#log(`phones: server error: ${String(error)}`));
    ws.on('connection', (socket) => this.#accept(socket));
    this.#http = http;
    this.#ws = ws;
    this.#log(`phones: listening on port ${this.port} (home network only)`);
  }

  async stop(): Promise<void> {
    for (const socket of this.#sockets) socket.close(1001, 'stopping');
    await new Promise<void>((resolve) => (this.#ws ? this.#ws.close(() => resolve()) : resolve()));
    await new Promise<void>((resolve) =>
      this.#http ? this.#http.close(() => resolve()) : resolve(),
    );
    this.#http = undefined;
    this.#ws = undefined;
  }

  /** A one-time pairing code (valid 5 minutes), to put in the QR code's address. */
  newPairingCode(now = Date.now()): string {
    for (const [code, expires] of this.#codes) if (expires < now) this.#codes.delete(code);
    const code = randomBytes(16).toString('hex');
    this.#codes.set(code, now + PAIRING_MS);
    return code;
  }

  /** The address to show as a QR code: http://<wifi address>:<port>/phone#pair=<code>. */
  pairingUrl(code: string, address = lanAddress()): string {
    return `http://${address ?? '127.0.0.1'}:${this.port}/phone#pair=${code}`;
  }

  /** Forgets every paired phone and disconnects them. */
  async forgetAll(): Promise<void> {
    this.#devices = [];
    this.#saveDevices();
    for (const socket of this.#sockets) socket.close(4001, 'forgotten');
  }

  #serveHttp(req: IncomingMessage, res: ServerResponse) {
    if (!isPrivate(req.socket.remoteAddress)) return end(res, 403);
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/phone') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy':
          "default-src 'self'; connect-src 'self' ws: ; media-src 'self'; style-src 'self' 'unsafe-inline'",
        'cache-control': 'no-store',
      });
      return res.end(PHONE_PAGE);
    }
    if (req.method === 'GET' && url.pathname === '/phone.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      return res.end(PHONE_SCRIPT);
    }
    if (req.method === 'POST' && url.pathname === '/pair') return this.#pair(req, res);
    const audio = /^\/audio\/([a-z0-9-]+)\.wav$/.exec(url.pathname);
    if (req.method === 'GET' && audio?.[1]) {
      if (!this.#device(url.searchParams.get('token') ?? '')) return end(res, 403);
      const file = this.#options.hub.audioFile(audio[1]);
      if (!file) return end(res, 404);
      res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': statSync(file).size });
      createReadStream(file).pipe(res);
      return;
    }
    end(res, 404);
  }

  #pair(req: IncomingMessage, res: ServerResponse) {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString('utf8');
      if (body.length > 1000) req.destroy();
    });
    req.on('end', () => {
      let code = '';
      let name = 'Phone';
      try {
        const data = JSON.parse(body) as { code?: unknown; name?: unknown };
        code = typeof data.code === 'string' ? data.code : '';
        if (typeof data.name === 'string' && data.name.trim()) name = data.name.trim().slice(0, 40);
      } catch {
        return end(res, 400);
      }
      const expires = this.#codes.get(code);
      if (!expires || expires < Date.now()) return end(res, 403);
      this.#codes.delete(code); // one time only
      const device = {
        token: randomBytes(24).toString('hex'),
        name,
        pairedAt: new Date(this.#options.now?.() ?? Date.now()).toISOString(),
      };
      this.#devices.push(device);
      this.#saveDevices();
      this.#log(`phones: paired "${name}"`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ token: device.token }));
    });
  }

  #accept(socket: WebSocket) {
    const timer = setTimeout(() => socket.close(4000, 'no hello'), HELLO_TIMEOUT_MS);
    socket.once('message', (raw) => {
      clearTimeout(timer);
      let data: unknown;
      try {
        data = JSON.parse(String(raw));
      } catch {
        data = undefined;
      }
      const hello = Hello.safeParse(data);
      const device = hello.success ? this.#device(hello.data.token) : undefined;
      if (!hello.success || hello.data.role !== 'client' || !device) {
        socket.send(JSON.stringify({ type: 'error', code: 'unauthorized', message: 'Pair again' }));
        socket.close(4001, 'unauthorized');
        return;
      }
      if (hello.data.protocol.split('.')[0] !== PROTOCOL_VERSION) {
        socket.close(4002, 'unsupported-protocol');
        return;
      }
      device.lastSeen = new Date(this.#options.now?.() ?? Date.now()).toISOString();
      this.#saveDevices();
      this.#sockets.add(socket);
      socket.on('close', () => this.#sockets.delete(socket));
      this.#options.hub.attachRemoteClient(socket, `phone "${device.name}"`, (m) =>
        this.#forPhone(m, device.token),
      );
    });
  }

  /** Phones get audio links on this gateway, with their own token (never the hub's). */
  #forPhone(message: HubToClient, token: string): HubToClient {
    if ((message.type !== 'challenge' && message.type !== 'daily.question') || !message.audioUrl) {
      return message;
    }
    const id = /\/audio\/([a-z0-9-]+)\.wav/.exec(message.audioUrl)?.[1];
    const { audioUrl: _hubLink, ...rest } = message;
    return id ? { ...rest, audioUrl: `/audio/${id}.wav?token=${token}` } : rest;
  }

  #device(token: string): Device | undefined {
    this.#forgetUnused();
    const given = Buffer.from(token);
    return this.#devices.find((d) => {
      const known = Buffer.from(d.token);
      return known.length === given.length && timingSafeEqual(known, given);
    });
  }

  /** Forgets phones not used for 30 days (by their last connection, else their pairing). */
  #forgetUnused() {
    const now = this.#options.now?.() ?? Date.now();
    const kept = this.#devices.filter((d) => {
      const seen = Date.parse(d.lastSeen ?? d.pairedAt);
      return Number.isFinite(seen) && now - seen < PHONE_UNUSED_MS;
    });
    if (kept.length === this.#devices.length) return;
    for (const d of this.#devices) {
      if (!kept.includes(d)) this.#log(`phones: forgot "${d.name}" (not used for 30 days)`);
    }
    this.#devices = kept;
    this.#saveDevices();
  }

  #file(): string | undefined {
    const option = this.#options.devicesFile;
    if (option === false) return undefined;
    return option ?? join(configDir(), 'devices.json');
  }

  #loadDevices(): Device[] {
    const file = this.#file();
    if (!file) return [];
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as { devices?: Device[] };
      return Array.isArray(data.devices) ? data.devices : [];
    } catch {
      return [];
    }
  }

  #saveDevices() {
    const file = this.#file();
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ devices: this.#devices }, null, 2)}\n`);
  }
}

/** The PC's address on the home network (first private IPv4), if any. */
export function lanAddress(): string | undefined {
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal && isPrivate(net.address)) return net.address;
    }
  }
  return undefined;
}

/** Home-network addresses only: 10/8, 172.16/12, 192.168/16, link-local, and this PC. */
export function isPrivate(address: string | undefined): boolean {
  if (!address) return false;
  const ip = address.replace(/^::ffff:/, '');
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (/^(10\.|192\.168\.|169\.254\.)/.test(ip)) return true;
  const m = /^172\.(\d+)\./.exec(ip);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return /^f[cd]|^fe80:/i.test(ip); // IPv6 unique-local and link-local
}

function end(res: ServerResponse, status: number) {
  res.writeHead(status).end();
}
