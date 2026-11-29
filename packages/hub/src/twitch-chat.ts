import { type ChatLine, chatLineFromIrc, parseIrcLine } from '@game-learning/core';
import WebSocket from 'ws';

/** Where chat comes from. The real one is Twitch (below); tests use a fake one. */
export interface ChatSource {
  start(handlers: ChatHandlers): void;
  stop(): void;
}

export interface ChatHandlers {
  line(line: ChatLine): void;
  status(status: ChatStatus): void;
}

/** "not-found": Twitch never confirmed the join (it stays silent for a channel that does not exist). */
export type ChatStatus = 'connecting' | 'connected' | 'offline' | 'not-found';

/** The little of a WebSocket the client uses (so tests can pass a fake one). */
export interface ChatSocket {
  send(data: string): void;
  close(): void;
  on(event: 'open', listener: () => void): unknown;
  on(event: 'message', listener: (data: unknown) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface TwitchChatOptions {
  /** Channel name, without "#". */
  channel: string;
  /** Default: Twitch's IRC over WebSocket. Tests point it at a local fake. */
  url?: string;
  /** Opens a socket (default: a real WebSocket). */
  connect?: (url: string) => ChatSocket;
  log?: (message: string) => void;
  /** Reconnect waits (ms): doubles from `minMs` up to `maxMs`. */
  backoff?: { minMs: number; maxMs: number };
  /** No line at all for this long (Twitch pings about every 5 minutes): reconnect. */
  silenceMs?: number;
  /**
   * No join confirmation (ROOMSTATE or the end of the names list) this long after JOIN: the
   * channel does not exist. Twitch sends no error for that, only silence. Default 10 s.
   */
  joinTimeoutMs?: number;
  /** After "not-found", try again this rarely (the name may have been a hiccup). Default 60 s. */
  notFoundRetryMs?: number;
}

export const TWITCH_IRC_URL = 'wss://irc-ws.chat.twitch.tv:443';

/**
 * Reads a Twitch channel's chat anonymously and read-only: IRC over WebSocket with a
 * "justinfan" nick, no account, no OAuth, nothing is ever posted. Answers PING, follows
 * RECONNECT and reconnects by itself (waiting longer each time) when the connection drops.
 */
export class TwitchChat implements ChatSource {
  readonly #options: TwitchChatOptions;
  readonly #log: (message: string) => void;
  #socket: ChatSocket | undefined;
  #handlers: ChatHandlers | undefined;
  #stopped = true;
  #retryMs: number;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #silence: ReturnType<typeof setTimeout> | undefined;
  #joinTimer: ReturnType<typeof setTimeout> | undefined;
  #status: ChatStatus = 'offline';

  constructor(options: TwitchChatOptions) {
    this.#options = options;
    this.#log = options.log ?? (() => {});
    this.#retryMs = options.backoff?.minMs ?? 1_000;
  }

  start(handlers: ChatHandlers): void {
    this.#handlers = handlers;
    this.#stopped = false;
    this.#open();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retry);
    clearTimeout(this.#silence);
    clearTimeout(this.#joinTimer);
    const socket = this.#socket;
    this.#socket = undefined;
    try {
      socket?.close();
    } catch {
      // Already closed.
    }
    this.#setStatus('offline');
  }

  #open() {
    if (this.#stopped) return;
    const url = this.#options.url ?? TWITCH_IRC_URL;
    const channel = this.#options.channel.toLowerCase();
    // A channel already known to be missing stays "not-found" while we try again quietly.
    if (this.#status !== 'not-found') this.#setStatus('connecting');
    let socket: ChatSocket;
    try {
      socket = (this.#options.connect ?? realSocket)(url);
    } catch (error) {
      this.#log(`twitch: could not connect (${String(error)})`);
      return this.#reconnectLater();
    }
    this.#socket = socket;
    socket.on('open', () => {
      if (socket !== this.#socket) return;
      // Anonymous login: any "justinfan" nick, no password needed (read-only).
      const nick = `justinfan${10_000 + Math.floor(Math.random() * 89_999)}`;
      socket.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      socket.send(`NICK ${nick}`);
      socket.send(`JOIN #${channel}`);
      this.#heard();
      clearTimeout(this.#joinTimer);
      this.#joinTimer = setTimeout(() => {
        if (socket !== this.#socket) return;
        this.#log(
          `twitch: #${channel} did not answer: no such channel? Check the name in the settings`,
        );
        this.#setStatus('not-found');
        this.#socket = undefined;
        socket.close();
        this.#retryLater(this.#options.notFoundRetryMs ?? 60_000);
      }, this.#options.joinTimeoutMs ?? 10_000);
      this.#joinTimer.unref?.();
    });
    socket.on('message', (data) => {
      if (socket !== this.#socket) return;
      this.#heard();
      for (const raw of String(data).split('\r\n')) this.#onLine(socket, raw);
    });
    socket.on('error', (error) => this.#log(`twitch: ${error.message}`));
    socket.on('close', () => {
      if (socket !== this.#socket) return;
      this.#socket = undefined;
      this.#reconnectLater();
    });
  }

  #onLine(socket: ChatSocket, raw: string) {
    const message = parseIrcLine(raw);
    if (!message) return;
    switch (message.command) {
      case 'PING':
        socket.send(`PONG :${message.params[0] ?? 'tmi.twitch.tv'}`);
        return;
      case 'RECONNECT': // Twitch is restarting a server: connect again.
        this.#log('twitch: asked to reconnect');
        this.#socket = undefined;
        socket.close();
        this.#retryMs = this.#options.backoff?.minMs ?? 1_000;
        this.#reconnectLater();
        return;
      case 'ROOMSTATE':
      case '366': // end of the names list: the channel is joined
        clearTimeout(this.#joinTimer);
        if (this.#status !== 'connected') {
          this.#log(`twitch: reading chat of #${this.#options.channel}`);
          this.#retryMs = this.#options.backoff?.minMs ?? 1_000;
        }
        this.#setStatus('connected');
        return;
      case 'PRIVMSG': {
        const line = chatLineFromIrc(message);
        if (line) this.#handlers?.line(line);
        return;
      }
    }
  }

  /** Something arrived: the connection is alive. A long silence means it died quietly. */
  #heard() {
    clearTimeout(this.#silence);
    this.#silence = setTimeout(
      () => {
        this.#log('twitch: no news from the chat for a while; reconnecting');
        const socket = this.#socket;
        this.#socket = undefined;
        socket?.close();
        this.#reconnectLater();
      },
      this.#options.silenceMs ?? 6 * 60_000,
    );
    this.#silence.unref?.();
  }

  #reconnectLater() {
    clearTimeout(this.#silence);
    clearTimeout(this.#joinTimer);
    if (this.#stopped) return;
    if (this.#status !== 'not-found') this.#setStatus('connecting');
    const wait = this.#retryMs;
    this.#retryMs = Math.min(wait * 2, this.#options.backoff?.maxMs ?? 30_000);
    this.#retryLater(wait);
  }

  #retryLater(wait: number) {
    clearTimeout(this.#silence);
    if (this.#stopped) return;
    clearTimeout(this.#retry);
    this.#retry = setTimeout(() => this.#open(), wait);
    this.#retry.unref?.();
  }

  #setStatus(status: ChatStatus) {
    if (status === this.#status) return;
    this.#status = status;
    this.#handlers?.status(status);
  }
}

function realSocket(url: string): ChatSocket {
  return new WebSocket(url, { handshakeTimeout: 10_000 });
}
