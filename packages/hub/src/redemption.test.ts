import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Question } from '@game-learning/content';
import { DEFAULT_REDEMPTION, DeathRecovery, Engine } from '@game-learning/core';
import type { FeedbackMessage } from '@game-learning/protocol';
import { connectGame, type SimulatedGame } from '@game-learning/simulator';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { FileProgressStore, readProgressFile } from './progress-store.ts';
import { redemptionLine, withRedemptionLine } from './redemption-text.ts';
import { reportHtml } from './report.ts';
import { Hub } from './server.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'The Sun is a star.',
    answer: true,
    explanation: 'Yes.',
    difficulty: 1,
  },
];

let hub: Hub | undefined;
let game: SimulatedGame | undefined;
let client: WebSocket | undefined;
afterEach(async () => {
  game?.close();
  client?.close();
  await hub?.stop();
  hub = game = client = undefined;
});

/** A screen that collects what it gets and can answer. */
async function connectScreen(h: Hub) {
  const socket = new WebSocket(`ws://127.0.0.1:${h.port}/`, { origin: 'app://overlay' });
  const inbox: Record<string, unknown>[] = [];
  socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
  await new Promise((resolve) => socket.once('open', resolve));
  socket.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'client',
      token: h.token,
      client: { id: 'ui', name: 'UI', version: '0' },
    }),
  );
  const next = async (match: (m: Record<string, unknown>) => boolean) => {
    for (let i = 0; i < 200; i++) {
      const index = inbox.findIndex(match);
      if (index >= 0) return inbox.splice(index, 1)[0] as Record<string, unknown>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('message not received');
  };
  return { socket, next, inbox };
}

describe('redemption through the hub, with the simulator', () => {
  it('wrong → held (saved) → right later → won back double, Geo confirmed by the game', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'gl-redeem-')), 'progress.json');
    const store = new FileProgressStore(file);
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      store,
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [{ name: 'currency.grant', amount: 50 }] },
      redemption: { ...DEFAULT_REDEMPTION, minGapMs: 0 },
    });
    hub = new Hub({ engine, port: 0, discoveryPath: false, allowedOrigins: ['app://overlay'] });
    await hub.start();
    const screen = await connectScreen(hub);
    client = screen.socket;
    game = await connectGame(hub.port, hub.token, ['currency.grant']);
    await screen.next((m) => m.type === 'state' && (m.games as unknown[]).length === 1);

    const answer = (challengeId: unknown, value: boolean) =>
      screen.socket.send(
        JSON.stringify({ type: 'answer', challengeId, answer: { kind: 'boolean', value } }),
      );

    game.die();
    const first = await screen.next((m) => m.type === 'challenge');
    expect(first.redeem).toBeUndefined();
    answer(first.id, false);
    const held = (await screen.next((m) => m.type === 'feedback')) as FeedbackMessage;
    expect(held.held).toEqual({
      rewards: [
        { kind: 'xp', name: 'xp', amount: 10 },
        { kind: 'effect', name: 'currency.grant', amount: 50 },
      ],
      multiplier: 2,
    });
    await screen.next((m) => m.type === 'state' && m.debts === 1);
    store.flush();
    expect(readProgressFile(file).debts).toMatchObject([{ questionId: 'q1' }]);

    game.die();
    const again = await screen.next((m) => m.type === 'challenge');
    expect(again.redeem).toEqual({ multiplier: 2 });
    answer(again.id, true);
    const won = (await screen.next((m) => m.type === 'feedback')) as FeedbackMessage;
    expect(won.redeemed).toEqual({ multiplier: 2 });
    expect(won.rewards).toEqual([{ kind: 'xp', name: 'xp', amount: 20 }]);
    // The simulator applies the effect; only then the screen hears about the Geo.
    const reward = await screen.next((m) => m.type === 'reward');
    expect(reward).toMatchObject({
      name: 'currency.grant',
      amount: 100,
      status: 'applied',
      redeemed: true,
    });
    expect(game.received.some((m) => m.type === 'effect' && m.params.amount === 100)).toBe(true);

    store.flush();
    const saved = readProgressFile(file);
    expect(saved.debts).toEqual([]);
    expect(saved.xp).toBe(20);
  });

  it('a game that draws its own card gets the line in the explanation (no mod change)', async () => {
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'ar' },
      questions,
      store: new FileProgressStore(join(mkdtempSync(join(tmpdir(), 'gl-redeem-')), 'p.json')),
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [{ name: 'currency.grant', amount: 50 }] },
      redemption: DEFAULT_REDEMPTION,
    });
    hub = new Hub({ engine, port: 0, discoveryPath: false });
    await hub.start();
    const socket = new WebSocket(`ws://127.0.0.1:${hub.port}/`);
    client = socket;
    const inbox: Record<string, unknown>[] = [];
    socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
    await new Promise((resolve) => socket.once('open', resolve));
    const send = (m: unknown) => socket.send(JSON.stringify(m));
    send({
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: hub.token,
      integration: { id: 'hollow-knight', name: 'HK', version: '0' },
      game: { id: 'hollow-knight', name: 'Hollow Knight' },
      capabilities: {
        events: ['player.died'],
        effects: ['currency.grant'],
        surface: { kind: 'in-game', input: ['controller'] },
      },
    });
    const next = async (type: string) => {
      for (let i = 0; i < 200; i++) {
        const m = inbox.find((x) => x.type === type);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`no ${type}`);
    };
    await next('welcome');
    send({ type: 'event', id: 'd1', name: 'player.died', at: new Date().toISOString() });
    const challenge = await next('challenge');
    send({ type: 'answer', challengeId: challenge.id, answer: { kind: 'boolean', value: false } });
    const feedback = (await next('feedback')) as FeedbackMessage;
    expect(feedback.explanation.startsWith('Yes.\n\n')).toBe(true);
    expect(feedback.explanation).toContain('ظلّك يحتفظ لك');
    expect(feedback.explanation).toContain('+50');
    expect(feedback.explanation).toContain('مضاعفة');
    expect(feedback.held).toBeDefined();
  });
});

describe('redemption text', () => {
  const base: FeedbackMessage = {
    type: 'feedback',
    challengeId: 'c',
    correct: false,
    correctAnswer: { kind: 'boolean', value: true },
    explanation: 'Because.',
    rewards: [],
  };

  it('says what the Shade holds, and "Redeemed!" without claiming in-game amounts', () => {
    const held = {
      ...base,
      held: {
        rewards: [{ kind: 'effect' as const, name: 'currency.grant', amount: 50 }],
        multiplier: 2,
      },
    };
    expect(redemptionLine(held, 'en')).toBe(
      'Your Shade is holding +50 Geo for you. Get this one right later to win it back double.',
    );
    expect(redemptionLine({ ...held, held: { ...held.held, multiplier: 1.5 } }, 'en')).toContain(
      '×1.5',
    );
    const redeemed = { ...base, correct: true, redeemed: { multiplier: 2 } };
    expect(redemptionLine(redeemed, 'en')).toBe('Redeemed! Your Shade gave back what it held, ×2.');
    expect(withRedemptionLine(base, 'en')).toBe(base);
    expect(withRedemptionLine(redeemed, 'en').explanation).toBe(
      'Because.\n\nRedeemed! Your Shade gave back what it held, ×2.',
    );
  });

  it('My progress lists open debts with what each is worth', () => {
    const html = reportHtml(
      {
        xp: 0,
        totals: { facts: 0, asked: 0, right: 0, strong: 0, learning: 0, weak: 0, 'not-seen': 0 },
        lessons: [],
        debts: [
          {
            questionId: 'q1',
            prompt: 'The Sun is a star.',
            missedAt: '2026-11-27T12:00:00.000Z',
            heldReward: [{ kind: 'effect', name: 'currency.grant', amount: 50 }],
          },
        ],
      },
      { title: 'P', language: 'en', redeemMultiplier: 2 },
    );
    expect(html).toContain('Open debts');
    expect(html).toContain('Holds: <bdi>+50 Geo</bdi>');
    expect(html).toContain('Win back: <bdi>+100 Geo</bdi>');
  });
});
