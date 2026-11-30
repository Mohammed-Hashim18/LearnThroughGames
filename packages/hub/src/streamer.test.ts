import type { Question } from '@game-learning/content';
import { DeathRecovery, Engine, MemoryProgressStore } from '@game-learning/core';
import type {
  AnswerMessage,
  ChallengeMessage,
  ChatVotesMessage,
  HubToClient,
} from '@game-learning/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { STREAMER_OFF } from './create.ts';
import { Hub } from './server.ts';
import { StreamerChat, type StreamerOptions } from './streamer.ts';
import type { ChatHandlers, ChatSource } from './twitch-chat.ts';

/** A fake chat: the test types messages as viewers. */
class FakeChat implements ChatSource {
  handlers: ChatHandlers | undefined;
  stopped = false;
  constructor(readonly channel: string) {}
  start(handlers: ChatHandlers) {
    this.handlers = handlers;
    handlers.status('connected');
  }
  stop() {
    this.stopped = true;
  }
  say(user: string, text: string) {
    this.handlers?.line({ user, name: user, text, channel: this.channel });
  }
}

const ON: StreamerOptions = {
  enabled: true,
  channel: 'https://twitch.tv/SomeStreamer',
  chatDecides: false,
  topChatters: true,
  voteSeconds: 20,
};

const mc = (id: string, timeLimitSeconds?: number): ChallengeMessage => ({
  type: 'challenge',
  id,
  reason: 'player.died',
  language: 'en',
  view: {
    kind: 'multiple-choice',
    prompt: 'Biggest planet?',
    choices: ['Mars', 'Jupiter', 'Venus'],
  },
  offer: [],
  ...(timeLimitSeconds ? { timeLimitSeconds } : {}),
});
const feedback = (challengeId: string, index: number): HubToClient => ({
  type: 'feedback',
  challengeId,
  correct: true,
  correctAnswer: { kind: 'choice', index },
  explanation: '',
  rewards: [],
});

describe('StreamerChat', () => {
  let chats: FakeChat[];
  let sent: ChatVotesMessage[];
  let answers: AnswerMessage[];
  let streamer: StreamerChat;

  const make = (options: StreamerOptions = ON) => {
    streamer = new StreamerChat(options, {
      send: (m) => {
        if (m.type === 'chat.votes') sent.push(m);
      },
      answer: (m) => answers.push(m),
      source: (channel) => {
        const chat = new FakeChat(channel);
        chats.push(chat);
        return chat;
      },
    });
    return streamer;
  };
  const chat = () => {
    const last = chats.at(-1);
    if (!last) throw new Error('no chat');
    return last;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    chats = [];
    sent = [];
    answers = [];
  });
  afterEach(() => {
    streamer?.stop();
    vi.useRealTimers();
  });

  it('is off by default and with no valid channel', () => {
    make(STREAMER_OFF);
    expect(chats).toHaveLength(0);
    streamer.observe(mc('q1'));
    expect(sent).toHaveLength(0);
    make({ ...ON, channel: 'not a channel' });
    expect(chats).toHaveLength(0);
  });

  it('opens a vote with each question and sends live counts', () => {
    make();
    expect(chat().channel).toBe('somestreamer');
    streamer.observe(mc('q1'));
    expect(sent.at(-1)).toMatchObject({ challengeId: 'q1', counts: [0, 0, 0], voters: 0 });
    chat().say('ann', '2');
    chat().say('bob', '!b');
    chat().say('cat', 'lol');
    chat().say('ann', '1'); // second vote: ignored
    expect(sent).toHaveLength(1); // updates are grouped
    vi.advanceTimersByTime(300);
    expect(sent.at(-1)).toMatchObject({
      channel: 'somestreamer',
      status: 'connected',
      counts: [0, 2, 0],
      voters: 2,
      decides: false,
    });
    expect(sent.at(-1)?.decideSeconds).toBeUndefined();
  });

  it('says whether chat was right, and keeps score and top chatters', () => {
    make();
    streamer.observe(mc('q1'));
    chat().say('ann', '2');
    chat().say('bob', '2');
    chat().say('cat', '1');
    streamer.observe(feedback('q1', 1));
    expect(sent.at(-1)).toMatchObject({
      result: { majority: 1, right: true },
      score: { right: 1, rounds: 1 },
      top: [
        { name: 'ann', right: 1 },
        { name: 'bob', right: 1 },
      ],
    });
    streamer.observe(mc('q2'));
    chat().say('cat', '3');
    streamer.observe(feedback('q2', 0));
    expect(sent.at(-1)).toMatchObject({
      result: { majority: 2, right: false },
      score: { right: 1, rounds: 2 },
    });
    // Late votes after the answer change nothing.
    chat().say('dan', '1');
    vi.advanceTimersByTime(1_000);
    expect(sent.at(-1)?.challengeId).toBe('q2');
    expect(sent.at(-1)?.result).toBeDefined();
  });

  it('hides top chatters when the streamer turns them off', () => {
    make({ ...ON, topChatters: false });
    streamer.observe(mc('q1'));
    expect(sent.at(-1)?.top).toBeUndefined();
  });

  it('does not open a vote for typed, ordering or matching questions', () => {
    make();
    streamer.observe({ ...mc('q1'), view: { kind: 'typed', prompt: 'Name it' } });
    expect(sent).toHaveLength(0);
  });

  it('chat decides: sends the majority when the time runs out', () => {
    make({ ...ON, chatDecides: true });
    streamer.observe(mc('q1', 10));
    expect(sent.at(-1)).toMatchObject({ decides: true, decideSeconds: 10 });
    chat().say('ann', 'C');
    vi.advanceTimersByTime(9_999);
    expect(answers).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(answers).toEqual([
      { type: 'answer', challengeId: 'q1', answer: { kind: 'choice', index: 2 } },
    ]);
    streamer.observe(feedback('q1', 2));
    expect(sent.at(-1)?.result).toEqual({ majority: 2, right: true, decided: true });
  });

  it('chat decides: uses its own vote time without a time limit; true/false as a boolean', () => {
    make({ ...ON, chatDecides: true, voteSeconds: 15 });
    streamer.observe({ ...mc('q1'), view: { kind: 'true-false', prompt: 'Is it?' } });
    chat().say('ann', 'false');
    vi.advanceTimersByTime(15_000);
    expect(answers[0]?.answer).toEqual({ kind: 'boolean', value: false });
  });

  it("chat decides: the streamer's own answer wins; no votes means no answer", () => {
    make({ ...ON, chatDecides: true });
    streamer.observe(mc('q1', 10));
    chat().say('ann', '1');
    streamer.observe(feedback('q1', 1)); // the streamer answered first
    vi.advanceTimersByTime(20_000);
    expect(answers).toHaveLength(0);
    streamer.observe(mc('q2', 10));
    vi.advanceTimersByTime(20_000);
    expect(answers).toHaveLength(0);
  });

  it('reconnects when the channel changes, and stops when turned off', () => {
    make();
    const first = chat();
    streamer.update({ ...ON, chatDecides: true }); // same channel: same connection
    expect(chats).toHaveLength(1);
    streamer.update({ ...ON, channel: 'other_one' });
    expect(first.stopped).toBe(true);
    expect(chat().channel).toBe('other_one');
    streamer.update(STREAMER_OFF);
    expect(chat().stopped).toBe(true);
    expect(streamer.channel).toBe('');
  });
});

describe('streamer mode in the hub', () => {
  const questions: Question[] = [
    {
      id: 'q1',
      type: 'true-false',
      factIds: ['f1'],
      prompt: 'Jupiter is the biggest planet.',
      answer: true,
      explanation: 'Yes.',
      difficulty: 1,
    },
  ];
  let hub: Hub | undefined;
  let streamer: StreamerChat | undefined;
  afterEach(async () => {
    streamer?.stop();
    await hub?.stop();
  });

  async function start(options: StreamerOptions, answerSeconds = 0) {
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      store: new MemoryProgressStore(),
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
      answerSeconds,
    });
    const h = new Hub({ engine, port: 0, discoveryPath: false, tickMs: 100 });
    hub = h;
    await h.start();
    const chat = new FakeChat('somestreamer');
    // Wired like createHub does.
    const s = new StreamerChat(options, {
      send: (m) => h.sendToClients(m),
      answer: (m) => h.answer(m),
      source: () => chat,
    });
    streamer = s;
    h.watchScreens((m) => s.observe(m));
    const inbox: HubToClient[] = [];
    const connect = async (hello: Record<string, unknown>) => {
      const socket = new WebSocket(`ws://127.0.0.1:${h.port}/`);
      await new Promise((r) => socket.once('open', r));
      socket.send(JSON.stringify({ protocol: '1', token: h.token, type: 'hello', ...hello }));
      return socket;
    };
    const client = await connect({
      role: 'client',
      client: { id: 'ui', name: 'UI', version: '0' },
    });
    client.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
    const game = await connect({
      role: 'game',
      integration: { id: 'sim', name: 'Sim', version: '0' },
      game: { id: 'sim', name: 'Sim' },
      capabilities: { events: ['player.died'], effects: [] },
    });
    const next = async <T extends HubToClient['type']>(
      type: T,
      where: (m: Extract<HubToClient, { type: T }>) => boolean = () => true,
    ) => {
      for (let i = 0; i < 300; i++) {
        const found = inbox.find(
          (m): m is Extract<HubToClient, { type: T }> =>
            m.type === type && where(m as Extract<HubToClient, { type: T }>),
        );
        if (found) return found;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`no "${type}" message`);
    };
    const die = () =>
      game.send(
        JSON.stringify({
          type: 'event',
          id: 'e1',
          name: 'player.died',
          at: new Date().toISOString(),
        }),
      );
    return { chat, client, next, die };
  }

  it("shows chat's votes next to the question; the player's answer counts", async () => {
    const { chat, client, next, die } = await start(ON);
    die();
    const challenge = await next('challenge');
    await next('chat.votes', (m) => m.challengeId === challenge.id);
    chat.say('ann', '2'); // false
    chat.say('bob', '!2');
    await next('chat.votes', (m) => m.voters === 2);
    client.send(
      JSON.stringify({
        type: 'answer',
        challengeId: challenge.id,
        answer: { kind: 'boolean', value: true },
      }),
    );
    expect((await next('feedback')).correct).toBe(true);
    const result = await next('chat.votes', (m) => m.result !== undefined);
    expect(result.result).toEqual({ majority: 1, right: false });
    expect(result.counts).toEqual([0, 2]);
    expect(result.score).toEqual({ right: 0, rounds: 1 });
  });

  it("chat decides: chat's majority is the answer when the time runs out", async () => {
    const { chat, next, die } = await start({ ...ON, chatDecides: true }, 1);
    die();
    await next('chat.votes');
    chat.say('ann', 'true');
    const feedback = await next('feedback');
    expect(feedback.correct).toBe(true);
    expect(feedback.timedOut).toBeUndefined();
    const result = await next('chat.votes', (m) => m.result !== undefined);
    expect(result.result).toEqual({ majority: 0, right: true, decided: true });
  });
});
