import { EventEmitter } from 'node:events';
import type { ChatLine } from '@game-learning/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ChatSocket, type ChatStatus, TwitchChat } from './twitch-chat.ts';

/** A fake WebSocket: records what the client sends; the test plays the Twitch server. */
class FakeSocket extends EventEmitter implements ChatSocket {
  sent: string[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
  /** The server sends one WebSocket frame (may hold several IRC lines). */
  receive(...lines: string[]) {
    this.emit('message', Buffer.from(lines.map((l) => `${l}\r\n`).join('')));
  }
}

describe('TwitchChat', () => {
  let sockets: FakeSocket[];
  let lines: ChatLine[];
  let statuses: ChatStatus[];
  let chat: TwitchChat;

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    lines = [];
    statuses = [];
    chat = new TwitchChat({
      channel: 'SomeStreamer',
      connect: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      backoff: { minMs: 1_000, maxMs: 4_000 },
      silenceMs: 60_000,
    });
    chat.start({ line: (l) => lines.push(l), status: (s) => statuses.push(s) });
  });
  afterEach(() => {
    chat.stop();
    vi.useRealTimers();
  });

  const socket = () => {
    const last = sockets.at(-1);
    if (!last) throw new Error('no socket');
    return last;
  };

  it('logs in anonymously and read-only, and joins the channel', () => {
    expect(socket().url).toBe('wss://irc-ws.chat.twitch.tv:443');
    socket().emit('open');
    expect(socket().sent[0]).toBe('CAP REQ :twitch.tv/tags twitch.tv/commands');
    expect(socket().sent[1]).toMatch(/^NICK justinfan\d+$/);
    expect(socket().sent[2]).toBe('JOIN #somestreamer');
    // No password, no OAuth token, never a PRIVMSG.
    expect(socket().sent.join('\n')).not.toMatch(/PASS|oauth|PRIVMSG/i);
    expect(statuses).toEqual(['connecting']);
    socket().receive(
      ':tmi.twitch.tv 001 justinfan1 :Welcome, GLHF!',
      '@room-id=1 :tmi.twitch.tv ROOMSTATE #somestreamer',
    );
    expect(statuses).toEqual(['connecting', 'connected']);
  });

  it('passes on chat messages, several per frame', () => {
    socket().emit('open');
    socket().receive(
      '@display-name=Ann;user-id=1 :ann!ann@ann.tmi.twitch.tv PRIVMSG #somestreamer :2',
      '@display-name=Bob;user-id=2 :bob!bob@bob.tmi.twitch.tv PRIVMSG #somestreamer :!a',
      ':tmi.twitch.tv USERNOTICE #somestreamer :ignored',
    );
    expect(lines.map((l) => [l.name, l.text])).toEqual([
      ['Ann', '2'],
      ['Bob', '!a'],
    ]);
  });

  it('answers PING with PONG', () => {
    socket().emit('open');
    socket().receive('PING :tmi.twitch.tv');
    expect(socket().sent.at(-1)).toBe('PONG :tmi.twitch.tv');
  });

  it('reconnects when the connection drops, waiting longer each time', () => {
    socket().emit('open');
    socket().close();
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    socket().close();
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2); // now waits 2 s
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(3);
    // Joined again: the wait is back to the shortest.
    socket().emit('open');
    socket().receive(':tmi.twitch.tv 366 justinfan1 #somestreamer :End of /NAMES list');
    expect(statuses.at(-1)).toBe('connected');
    socket().close();
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(4);
  });

  it('follows RECONNECT from Twitch', () => {
    socket().emit('open');
    socket().receive(':tmi.twitch.tv RECONNECT');
    expect(sockets[0]?.closed).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
  });

  it('reconnects after a long silence', () => {
    socket().emit('open');
    socket().receive('@room-id=1 :tmi.twitch.tv ROOMSTATE #somestreamer'); // joined, then silence
    vi.advanceTimersByTime(60_000);
    expect(sockets[0]?.closed).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
  });

  it('a channel Twitch never confirms is "not-found" (Twitch sends no error, only silence)', () => {
    socket().emit('open');
    socket().receive(':tmi.twitch.tv 001 justinfan1 :Welcome, GLHF!');
    vi.advanceTimersByTime(9_999);
    expect(statuses.at(-1)).toBe('connecting');
    vi.advanceTimersByTime(1);
    expect(statuses.at(-1)).toBe('not-found');
    expect(sockets[0]?.closed).toBe(true);
  });

  it('after "not-found" it tries again once a minute, without flickering back to connecting', () => {
    socket().emit('open');
    vi.advanceTimersByTime(10_000);
    expect(statuses).toEqual(['connecting', 'not-found']);
    vi.advanceTimersByTime(59_999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
    socket().emit('open');
    expect(statuses).toEqual(['connecting', 'not-found']); // still not-found while trying
    // This time Twitch confirms (the channel exists now): connected.
    socket().receive('@room-id=1 :tmi.twitch.tv ROOMSTATE #somestreamer');
    expect(statuses.at(-1)).toBe('connected');
    vi.advanceTimersByTime(30_000);
    expect(statuses.at(-1)).toBe('connected'); // no late "not-found"
  });

  it('a confirmed join in time cancels the not-found check', () => {
    socket().emit('open');
    socket().receive(':tmi.twitch.tv 366 justinfan1 #somestreamer :End of /NAMES list');
    vi.advanceTimersByTime(30_000);
    expect(statuses).toEqual(['connecting', 'connected']);
    expect(sockets).toHaveLength(1);
  });

  it('stops for good: no reconnect, status offline', () => {
    socket().emit('open');
    chat.stop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(statuses.at(-1)).toBe('offline');
  });
});
