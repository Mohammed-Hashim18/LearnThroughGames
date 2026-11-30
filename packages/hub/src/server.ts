import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import type { Engine, LiveEngineOptions, Outbound } from '@game-learning/core';
import {
  type AnswerMessage,
  ClientToHub,
  type EffectResult,
  type FeedbackMessage,
  type GameHello,
  GameToHub,
  Hello,
  type HubToClient,
  type HubToGame,
  PROTOCOL_VERSION,
} from '@game-learning/protocol';
import { type Discovery, discoveryFile } from '@game-learning/protocol/discovery';
import { type WebSocket, WebSocketServer } from 'ws';
import { HttpGameBridge, sameToken } from './http-bridge.ts';

export interface HubOptions {
  engine: Engine;
  /** 0 picks a free port. */
  port: number;
  /**
   * Network interface to listen on. Keep the default (this computer only). Other devices
   * (phones, a console-facing game server) need LAN pairing first: see docs/PLATFORMS.md.
   */
  host?: string;
  /** Defaults to a fresh random token. */
  token?: string;
  /** Browser origins allowed to connect (e.g. the desktop app's renderer). Mods send no Origin. */
  allowedOrigins?: string[];
  /** Folder with pre-made question audio (<questionId>.wav), served at /audio/. */
  audioDir?: string;
  /** Where to write the discovery file; `false` to skip (tests). */
  discoveryPath?: string | false;
  /** How often time passes for the engine (timed questions), in ms. 0 turns it off. Default 5 s. */
  tickMs?: number;
  log?: (message: string) => void;
  /** Settings shown in a game's own options menu (games that declare settingsMenu). */
  settingsMenu?: SettingsMenu;
  /**
   * A game connected over the HTTP bridge (no WebSocket, e.g. Luanti) that has not polled for
   * this long counts as disconnected. Default 10 s.
   */
  httpGameTimeoutMs?: number;
  /** After every graded answer (e.g. so an open knowledge map can draw it at once). */
  onFeedback?: (feedback: FeedbackMessage) => void;
}

/** What the app lets a game's options menu read and change. */
export interface SettingsMenu {
  values(): Record<string, unknown>;
  locked(): boolean;
  /** Saves one value; false when refused (locked, or not a valid value). */
  set(key: string, value: unknown): boolean;
}

/** How the hub reaches a peer: a WebSocket, or the HTTP bridge's queue (games without WebSockets). */
interface Link {
  send(message: HubToClient | HubToGame): void;
  close(code: number, reason: string): void;
}

type Peer =
  | {
      role: 'game';
      link: Link;
      integrationId: string;
      showsChallenges: boolean;
      /**
       * It draws the companion: it gets the questions and answers to react to, also when it does
       * not show them (a pack in a language its font cannot draw).
       */
      drawsCompanion: boolean;
      /** It shows the settings in its own menu, so it gets "settings" after every change. */
      settingsMenu: boolean;
    }
  | {
      role: 'client';
      link: Link;
      /** Remote screens (phones) get messages adapted to them, e.g. their own audio links. */
      rewrite?: (message: HubToClient) => HubToClient;
    };

type GamePeer = Extract<Peer, { role: 'game' }>;

const HELLO_TIMEOUT_MS = 5_000;

/** Watches what the hub sends and what games report (the Study race client uses it). */
export interface HubObserver {
  /** Every message the hub sends (to screens or to a game). */
  outbound?(item: Outbound): void;
  /** A game's effect.result (also for effects the engine did not ask for). */
  effectResult?(result: EffectResult): void;
}

/**
 * The hub: accepts games and screens over WebSocket and runs the engine.
 * It is platform-neutral: a "screen" can be a PC overlay, a phone page, or a game's own UI.
 */
/** Game events passed on to screens as "moment" messages (docs/PROTOCOL.md). */
const MOMENTS = new Set([
  'player.died',
  'player.rested',
  'boss.started',
  'boss.ended',
  'area.entered',
  'play.started',
  'play.stopped',
]);

export class Hub {
  readonly token: string;
  readonly #options: HubOptions;
  readonly #log: (message: string) => void;
  readonly #peers = new Set<Peer>();
  readonly #observers = new Set<HubObserver>();
  #server: WebSocketServer | undefined;
  #http: Server | undefined;
  #discoveryPath: string | undefined;
  #ticker: ReturnType<typeof setInterval> | undefined;
  #bridge: HttpGameBridge | undefined;
  /** Streamer mode: listeners for every message the screens get. */
  readonly #screenWatchers = new Set<(message: HubToClient) => void>();

  constructor(options: HubOptions) {
    this.#options = options;
    this.token = options.token ?? randomBytes(24).toString('hex');
    this.#log = options.log ?? (() => {});
  }

  get port(): number {
    const address = this.#http?.address();
    if (!address || typeof address === 'string') throw new Error('Hub is not running');
    return address.port;
  }

  async start(): Promise<void> {
    const allowed = new Set(this.#options.allowedOrigins ?? []);
    this.#bridge = new HttpGameBridge(
      {
        token: this.token,
        allowedOrigins: allowed,
        log: this.#log,
        connect: (hello, link) => {
          const peer = this.#addGame(hello, { send: link.send, close: () => link.close() });
          return {
            message: (data) => this.#onGameMessage(peer, data),
            disconnect: () => this.#removeGame(peer),
          };
        },
      },
      { timeoutMs: this.#options.httpGameTimeoutMs ?? 10_000 },
    );
    // One port for all: plain HTTP for audio files and games without WebSockets, WebSocket for
    // the protocol.
    const http = createServer((req, res) => this.#serveHttp(req, res));
    // Listen first, then attach the WebSocket server: ws re-emits HTTP errors on itself, so a
    // busy port would otherwise throw from inside ws instead of rejecting here (and the app's
    // "use a free port" fallback would never run).
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(this.#options.port, this.#options.host ?? '127.0.0.1', () => {
        http.off('error', reject);
        resolve();
      });
    });
    const server = new WebSocketServer({
      server: http,
      maxPayload: 64 * 1024,
      verifyClient: ({ origin }: { origin: string | undefined }) => !origin || allowed.has(origin),
    });
    server.on('error', (error) => this.#log(`hub: server error: ${String(error)}`));
    this.#http = http;
    this.#server = server;
    server.on('connection', (socket) => this.#accept(socket));

    if (this.#options.discoveryPath !== false) {
      this.#discoveryPath = this.#options.discoveryPath ?? discoveryFile();
      const discovery: Discovery = {
        protocol: PROTOCOL_VERSION,
        port: this.port,
        token: this.token,
        pid: process.pid,
      };
      mkdirSync(dirname(this.#discoveryPath), { recursive: true });
      writeFileSync(this.#discoveryPath, JSON.stringify(discovery, null, 2));
    }
    // Every second: time limits and study breaks need a fine clock; a tick is cheap.
    const tickMs = this.#options.tickMs ?? 1_000;
    if (tickMs > 0) {
      this.#ticker = setInterval(() => this.#dispatch(this.#options.engine.tick()), tickMs);
      this.#ticker.unref?.();
    }
    this.#log(`hub: listening on ws://127.0.0.1:${this.port}`);
  }

  async stop(): Promise<void> {
    if (this.#ticker) clearInterval(this.#ticker);
    if (this.#discoveryPath) rmSync(this.#discoveryPath, { force: true });
    this.#bridge?.closeAll();
    for (const peer of this.#peers) peer.link.close(1001, 'hub stopping');
    await new Promise<void>((resolve) =>
      this.#server ? this.#server.close(() => resolve()) : resolve(),
    );
    await new Promise<void>((resolve) =>
      this.#http ? this.#http.close(() => resolve()) : resolve(),
    );
  }

  get engine(): Engine {
    return this.#options.engine;
  }

  /** Sends engine output (questions, effects) like the hub's own; used by the Study race. */
  send(outbound: Outbound[]): void {
    this.#dispatch(outbound);
  }

  /** Watches the hub's traffic; returns a function that stops watching. */
  observe(observer: HubObserver): () => void {
    this.#observers.add(observer);
    return () => this.#observers.delete(observer);
  }

  /** Address where a screen can fetch a question's audio, or undefined if there is none. */
  audioUrl(questionId: string): string | undefined {
    const dir = this.#options.audioDir;
    if (!dir || !SAFE_ID.test(questionId) || !existsSync(join(dir, `${questionId}.wav`))) {
      return undefined;
    }
    return `http://127.0.0.1:${this.port}/audio/${questionId}.wav?token=${this.token}`;
  }

  /**
   * GET /audio/<questionId>.wav?token=… — only ids, only from the audio folder, only with the token.
   * /game/… — the HTTP bridge for games without WebSockets (http-bridge.ts).
   */
  #serveHttp(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (this.#bridge && HttpGameBridge.handles(url.pathname)) return this.#bridge.handle(req, res);
    const match = /^\/audio\/([a-z0-9-]+)\.wav$/.exec(url.pathname);
    const dir = this.#options.audioDir;
    if (req.method !== 'GET' || !match?.[1] || !dir) return end(res, 404);
    if (!sameToken(url.searchParams.get('token') ?? '', this.token)) return end(res, 403);
    const file = join(dir, `${match[1]}.wav`);
    if (!existsSync(file)) return end(res, 404);
    res.writeHead(200, {
      'Content-Type': 'audio/wav',
      'Content-Length': statSync(file).size,
      'Cache-Control': 'private, max-age=3600',
    });
    this.#log(`hub: audio sent: ${match[1]}`);
    createReadStream(file).pipe(res);
  }

  #accept(socket: WebSocket) {
    const timer = setTimeout(() => socket.close(4000, 'no hello'), HELLO_TIMEOUT_MS);
    socket.once('message', (raw) => {
      clearTimeout(timer);
      const hello = Hello.safeParse(parse(raw));
      if (!hello.success)
        return this.#reject(socket, 'bad-message', 'First message must be "hello"');
      if (!sameToken(hello.data.token, this.token))
        return this.#reject(socket, 'unauthorized', 'Wrong token');
      if (hello.data.protocol.split('.')[0] !== PROTOCOL_VERSION) {
        return this.#reject(
          socket,
          'unsupported-protocol',
          `Hub speaks protocol ${PROTOCOL_VERSION}`,
        );
      }
      const welcome = {
        type: 'welcome',
        protocol: PROTOCOL_VERSION,
        sessionId: crypto.randomUUID(),
      } as const;

      if (hello.data.role === 'game') {
        send(socket, welcome);
        const peer = this.#addGame(hello.data, socketLink(socket));
        socket.on('message', (data) => this.#onGameMessage(peer, parse(data)));
        socket.on('close', () => this.#removeGame(peer));
      } else {
        this.#addClient(socket, hello.data.client.name);
      }
    });
  }

  /**
   * A screen that was authenticated elsewhere (a phone, by the phone gateway). It is a client
   * only: it can see and answer questions, never act as a game.
   */
  attachRemoteClient(
    socket: WebSocket,
    name: string,
    rewrite: (message: HubToClient) => HubToClient,
  ): void {
    this.#addClient(socket, name, rewrite);
  }

  #addClient(socket: WebSocket, name: string, rewrite?: (message: HubToClient) => HubToClient) {
    const peer: Peer = {
      role: 'client',
      link: socketLink(socket),
      ...(rewrite ? { rewrite } : {}),
    };
    this.#peers.add(peer);
    send(socket, {
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      sessionId: crypto.randomUUID(),
    });
    this.#log(`hub: client connected: ${name}`);
    for (const message of this.#options.engine.clientConnected()) {
      send(socket, rewrite ? rewrite(message) : message);
    }
    socket.on('message', (data) => this.#onClientMessage(peer, data));
    socket.on('close', () => this.#peers.delete(peer));
  }

  /** A game said hello (over WebSocket or the HTTP bridge): the same path for both. */
  #addGame(hello: GameHello, link: Link): GamePeer {
    const { engine } = this.#options;
    const integrationId = hello.integration.id;
    const peer: GamePeer = {
      role: 'game',
      link,
      integrationId,
      showsChallenges: engine.showsChallenges(hello),
      drawsCompanion: engine.drawsCompanion(hello),
      settingsMenu: hello.capabilities.settingsMenu === true,
    };
    this.#peers.add(peer);
    this.#log(
      `hub: game connected: ${hello.game.name} (${integrationId}), effects: ${hello.capabilities.effects.join(', ') || 'none'}`,
    );
    this.#dispatch(engine.gameConnected(hello));
    if (peer.settingsMenu) this.#sendSettings(link);
    return peer;
  }

  #removeGame(peer: GamePeer) {
    if (!this.#peers.delete(peer)) return;
    this.#log(`hub: game disconnected: ${peer.integrationId}`);
    this.#dispatch(this.#options.engine.gameDisconnected(peer.integrationId));
  }

  #sendSettings(link: Link) {
    const menu = this.#options.settingsMenu;
    if (!menu) return;
    link.send({
      type: 'settings',
      values: menu.values(),
      locked: menu.locked(),
      language: this.#options.engine.language,
    });
  }

  /** The audio file for a question, if the pack has one (for the phone gateway). */
  audioFile(questionId: string): string | undefined {
    const dir = this.#options.audioDir;
    if (!dir || !SAFE_ID.test(questionId)) return undefined;
    const file = join(dir, `${questionId}.wav`);
    return existsSync(file) ? file : undefined;
  }

  #onGameMessage(peer: GamePeer, raw: unknown) {
    const message = GameToHub.safeParse(raw);
    if (!message.success) return peer.link.send(badMessage(message.error.message));
    const { engine } = this.#options;
    const data = message.data;
    if (data.type === 'event') {
      this.#log(`hub: event ${data.name} from ${peer.integrationId}`);
      // Live voice: the game's talk button opens the microphone on the screens.
      if (data.name === 'voice.talk') this.#toClients({ type: 'talk' });
      // Live voice reacts to a few game moments ("ooh, a boss!").
      if (MOMENTS.has(data.name)) {
        this.#toClients({
          type: 'moment',
          name: data.name,
          ...(data.data ? { data: data.data } : {}),
        });
      }
      this.#dispatch(engine.handleGameEvent(peer.integrationId, data));
    } else if (data.type === 'settings.set') {
      const ok = this.#options.settingsMenu?.set(data.key, data.value) ?? false;
      this.#log(`hub: setting ${data.key} from the game ${ok ? 'saved' : 'refused'}`);
      this.#sendSettings(peer.link);
    } else if (data.type === 'effect.result') {
      this.#log(`hub: effect ${data.effectId} ${data.status}`);
      for (const o of this.#observers) o.effectResult?.(data);
      this.#dispatch(engine.handleEffectResult(data));
    } else if (!peer.showsChallenges) {
      peer.link.send(badMessage('Answers need a "surface" in the hello capabilities'));
    } else {
      this.#dispatch(this.#fromScreen(data));
    }
  }

  #onClientMessage(peer: Extract<Peer, { role: 'client' }>, raw: unknown) {
    const message = ClientToHub.safeParse(parse(raw));
    if (!message.success) return peer.link.send(badMessage(message.error.message));
    const data = message.data;
    const { engine } = this.#options;
    // Live voice: games show the companion talking while its voice plays on a screen.
    if (data.type === 'companion.voice') {
      for (const other of this.#peers) if (other.role === 'game') other.link.send(data);
      return;
    }
    // The companion's bonus comes from live voice on this PC only: never from a phone (a remote
    // screen), which could otherwise give itself rewards.
    if (data.type === 'companion.bonus' && peer.rewrite) {
      this.#log('hub: companion bonus refused: not from a screen on this PC');
      return;
    }
    // The daily review is between one screen and the hub: replies go to that screen only.
    if (data.type === 'daily.ask') return this.#dispatch(engine.handleDailyAsk(), peer);
    if (data.type === 'daily.answer') return this.#dispatch(engine.handleDailyAnswer(data), peer);
    this.#dispatch(this.#fromScreen(data));
  }

  #toClients(message: HubToClient) {
    for (const peer of this.#peers) if (peer.role === 'client') peer.link.send(message);
  }

  /** Answers, dismissals and "lesson read" from any screen (a client or a game's own UI). */
  #fromScreen(
    data: Exclude<ClientToHub, { type: 'companion.voice' | 'daily.ask' | 'daily.answer' }>,
  ): Outbound[] {
    const { engine } = this.#options;
    if (data.type === 'answer') return engine.handleAnswer(data);
    if (data.type === 'lesson.done') return engine.handleLessonDone(data.lessonId);
    if (data.type === 'request') return engine.handleRequest(data.what, data.prompt);
    if (data.type === 'companion.bonus') {
      const out = engine.handleCompanionBonus(data.size);
      this.#log(
        `hub: companion bonus (${data.size}) ${out.length > 0 ? 'given' : 'not given (limit, open question or no reward)'}: ${data.reason}`,
      );
      return out;
    }
    if (data.type === 'break.skip') return engine.handleBreakSkip(data.breakId);
    if (data.type === 'hint.request') return engine.handleHintRequest(data.challengeId);
    return engine.handleDismiss(data.challengeId);
  }

  /**
   * Calls `listener` with every message sent to the screens (questions, feedback…), e.g. for
   * streamer mode. Returns a function that stops it.
   */
  watchScreens(listener: (message: HubToClient) => void): () => void {
    this.#screenWatchers.add(listener);
    return () => this.#screenWatchers.delete(listener);
  }

  /** Sends a message to every screen (clients only; games with their own UI do not get it). */
  sendToClients(message: HubToClient): void {
    for (const peer of this.#peers) {
      if (peer.role === 'client') peer.link.send(peer.rewrite ? peer.rewrite(message) : message);
    }
  }

  /** Answers for the player, like a screen would (e.g. streamer mode's "chat decides"). */
  answer(message: AnswerMessage): void {
    this.#dispatch(this.#options.engine.handleAnswer(message));
  }

  /** Applies new settings to the running engine and tells every screen (no restart). */
  reconfigure(changes: Partial<LiveEngineOptions>) {
    this.#dispatch(this.#options.engine.reconfigure(changes));
    // Games with a settings menu also read some settings themselves (text size, the companion).
    for (const peer of this.#peers) {
      if (peer.role === 'game' && peer.settingsMenu) this.#sendSettings(peer.link);
    }
  }

  /** Sends what the engine wants sent; `replyTo` gets the replies (the screen that asked). */
  #dispatch(outbound: Outbound[], replyTo?: Extract<Peer, { role: 'client' }>) {
    for (const item of outbound) {
      const m = item.message;
      if (item.to === 'reply') {
        const reply = item.message;
        if (replyTo) replyTo.link.send(replyTo.rewrite ? replyTo.rewrite(reply) : reply);
        continue;
      }
      if (m.type === 'challenge') this.#log(`hub: question sent: ${m.view.prompt}`);
      if (m.type === 'feedback') {
        this.#log(`hub: answer ${m.correct ? 'right' : 'wrong'}`);
        this.#options.onFeedback?.(m);
      }
      if (m.type === 'effect')
        this.#log(`hub: asking the game for ${m.name} ${JSON.stringify(m.params)}`);
      for (const o of this.#observers) o.outbound?.(item);
      for (const peer of this.#peers) {
        if (item.to === 'clients' && peer.role === 'client') {
          peer.link.send(peer.rewrite ? peer.rewrite(item.message) : item.message);
        }
        // Games with their own UI (e.g. a console game server) get questions like a screen.
        if (
          item.to === 'clients' &&
          peer.role === 'game' &&
          (peer.showsChallenges || peer.drawsCompanion) &&
          isForSurface(item.message)
        ) {
          peer.link.send(item.message);
        }
        if (
          item.to === 'game' &&
          peer.role === 'game' &&
          peer.integrationId === item.integrationId
        ) {
          peer.link.send(item.message);
        }
      }
      // After the screens got it, so what observers send (e.g. chat votes) comes second.
      if (item.to === 'clients') {
        for (const watcher of this.#screenWatchers) watcher(item.message);
      }
    }
  }

  #reject(
    socket: WebSocket,
    code: 'bad-message' | 'unauthorized' | 'unsupported-protocol',
    message: string,
  ) {
    this.#log(`hub: rejected a connection: ${message}`);
    send(socket, { type: 'error', code, message });
    socket.close(4001, code);
  }
}

function isForSurface(
  m: HubToClient,
): m is Extract<
  HubToClient,
  { type: 'challenge' | 'feedback' | 'reward' | 'lesson' | 'fact' | 'break' | 'hint' | 'notice' }
> {
  return ['challenge', 'feedback', 'reward', 'lesson', 'fact', 'break', 'hint', 'notice'].includes(
    m.type,
  );
}

const SAFE_ID = /^[a-z0-9-]+$/;

function end(res: ServerResponse, status: number) {
  res.writeHead(status).end();
}

function parse(raw: unknown): unknown {
  try {
    return JSON.parse(String(raw));
  } catch {
    return undefined;
  }
}

function send(socket: WebSocket, message: HubToClient | HubToGame) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function socketLink(socket: WebSocket): Link {
  return {
    send: (message) => send(socket, message),
    close: (code, reason) => socket.close(code, reason),
  };
}

function badMessage(detail: string): HubToGame {
  return { type: 'error', code: 'bad-message', message: detail.slice(0, 500) };
}
