import type { Lesson, Question } from '@game-learning/content';
import type {
  ChallengeMessage,
  Effect,
  FeedbackMessage,
  GameEvent,
  GameHello,
  RewardMessage,
  StateMessage,
} from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import {
  clearDebt,
  DEFAULT_REDEMPTION,
  type Debt,
  holdDebt,
  latestDebt,
  redeemAmount,
  redeemable,
  returnToDebt,
  validDebts,
} from './debts.ts';
import { Engine, MemoryProgressStore, type Outbound } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';

const debt = (questionId: string, minute: number, amount = 50): Debt => ({
  questionId,
  missedAt: new Date(Date.UTC(2026, 10, 27, 12, minute)).toISOString(),
  heldReward: [
    { kind: 'xp', name: 'xp', amount: 10 },
    { kind: 'effect', name: 'currency.grant', amount },
  ],
});

describe('debt ledger', () => {
  it('holds a debt once: a wrong answer again does not stack or move it', () => {
    const first = holdDebt([], debt('q1', 0), 5);
    const again = holdDebt(first, debt('q1', 9, 999), 5);
    expect(again).toEqual(first);
    expect(again[0]?.heldReward[1]?.amount).toBe(50);
  });

  it('keeps at most maxDebts: the oldest drops quietly', () => {
    let ledger: Debt[] = [];
    for (const [i, id] of ['q1', 'q2', 'q3', 'q4'].entries()) {
      ledger = holdDebt(ledger, debt(id, i), 3);
    }
    expect(ledger.map((d) => d.questionId)).toEqual(['q2', 'q3', 'q4']);
    expect(holdDebt([], debt('q1', 0), 0)).toEqual([]);
  });

  it('holds nothing when nothing was offered', () => {
    expect(holdDebt([], { ...debt('q1', 0), heldReward: [] }, 5)).toEqual([]);
  });

  it('clears, and gives back what could not be paid', () => {
    const ledger = holdDebt(holdDebt([], debt('q1', 0), 5), debt('q2', 1), 5);
    const cleared = clearDebt(ledger, 'q1');
    expect(cleared.map((d) => d.questionId)).toEqual(['q2']);
    const back = returnToDebt(
      cleared,
      debt('q1', 0),
      [{ kind: 'effect', name: 'currency.grant', amount: 50 }],
      5,
    );
    expect(back.find((d) => d.questionId === 'q1')).toMatchObject({
      missedAt: debt('q1', 0).missedAt,
      heldReward: [{ name: 'currency.grant', amount: 50 }],
    });
  });

  it('pays back × the multiplier; a hint still halves', () => {
    expect(redeemAmount(50, 2)).toBe(100);
    expect(redeemAmount(50, 1.5)).toBe(75);
    expect(redeemAmount(50, 2, true)).toBe(50);
    expect(redeemAmount(1, 1, true)).toBe(1);
  });

  it('waits a minimum gap before the question comes back for redemption', () => {
    const d = debt('q1', 0);
    const at = (minutes: number) => new Date(new Date(d.missedAt).getTime() + minutes * 60_000);
    expect(redeemable(d, at(5), DEFAULT_REDEMPTION.minGapMs)).toBe(false);
    expect(redeemable(d, at(10), DEFAULT_REDEMPTION.minGapMs)).toBe(true);
  });

  it('finds the latest debt made at a death (for the Shade)', () => {
    const ledger = [
      { ...debt('q1', 0), reason: 'player.died' },
      { ...debt('q2', 5), reason: 'player.rested' },
    ];
    expect(latestDebt(ledger)?.questionId).toBe('q2');
    expect(latestDebt(ledger, 'player.died')?.questionId).toBe('q1');
  });

  it('reads saved debts safely (hand-edited files)', () => {
    expect(validDebts(undefined)).toEqual([]);
    expect(validDebts([debt('q1', 0), { questionId: 3 }, null])).toEqual([debt('q1', 0)]);
  });
});

// ─── In the engine ────────────────────────────────────────────────────────────

const questions: Question[] = Array.from({ length: 8 }, (_, i) => ({
  id: `q${i + 1}`,
  type: 'true-false',
  factIds: [`f${i + 1}`],
  prompt: `Statement ${i + 1}`,
  answer: true,
  explanation: '',
  difficulty: 1,
}));

const hello: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'sim', name: 'Sim', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: ['currency.grant', 'hollow-knight:shield'] },
};

let n = 0;
const died = (): GameEvent => ({
  type: 'event',
  id: `e${++n}`,
  name: 'player.died',
  at: new Date().toISOString(),
});

const find = <T extends { type: string }>(out: Outbound[], type: T['type']) =>
  out.map((o) => o.message).find((m) => m.type === type) as T | undefined;

function setup(
  options: {
    store?: MemoryProgressStore;
    redemption?: typeof DEFAULT_REDEMPTION | undefined;
    hints?: number;
    start?: Date;
  } = {},
) {
  let now = options.start ?? new Date('2026-11-27T12:00:00Z');
  let ids = 0;
  const store = options.store ?? new MemoryProgressStore();
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store,
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: {
      xpForCorrect: 10,
      effects: [
        { name: 'currency.grant', amount: 50 },
        { name: 'hollow-knight:shield', amount: 5, hold: false },
      ],
    },
    redemption: 'redemption' in options ? options.redemption : DEFAULT_REDEMPTION,
    ...(options.hints ? { hints: options.hints, lessons } : {}),
    clock: () => now,
    newId: () => `id${++ids}`,
  });
  engine.gameConnected(hello);
  const wait = (minutes: number) => {
    now = new Date(now.getTime() + minutes * 60_000);
  };
  /** The game reports a death; returns the question asked. */
  const ask = () => {
    wait(1);
    const c = find<ChallengeMessage>(engine.handleGameEvent('sim', died()), 'challenge');
    if (!c) throw new Error('no question');
    return c;
  };
  const answer = (c: ChallengeMessage, right: boolean) =>
    engine.handleAnswer({
      type: 'answer',
      challengeId: c.id,
      answer: { kind: 'boolean', value: right },
    });
  return { engine, store, ask, answer, wait };
}

/** A lesson part for every fact, so true/false questions have a hint. */
const lessons = [
  {
    sourceLessonId: 'l1',
    title: 'Notes',
    sections: [
      {
        kind: 'explain',
        title: 'All',
        body: 'Everything.',
        factIds: questions.map((q) => q.factIds[0]),
      },
    ],
  },
] as unknown as Lesson[];

const amounts = (offer: { name: string; amount: number }[]) =>
  Object.fromEntries(offer.map((o) => [o.name, o.amount]));

describe('redemption in the engine', () => {
  it('a wrong answer holds the reward it would have paid (not the moment powers)', () => {
    const { ask, answer, store } = setup();
    const out = answer(ask(), false);
    const feedback = find<FeedbackMessage>(out, 'feedback');
    expect(feedback?.held).toEqual({
      rewards: [
        { kind: 'xp', name: 'xp', amount: 10 },
        { kind: 'effect', name: 'currency.grant', amount: 50 },
      ],
      multiplier: 2,
    });
    expect(find<StateMessage>(out, 'state')?.debts).toBe(1);
    expect(store.ledger).toHaveLength(1);
    expect(store.ledger[0]).toMatchObject({ questionId: 'q1', reason: 'player.died' });
    // Nothing was taken.
    expect(store.xp).toBe(0);
  });

  it('later, the missed question pays back double; the game confirms the Geo', () => {
    const { engine, ask, answer, store, wait } = setup();
    const missed = ask();
    answer(missed, false);
    for (let i = 0; i < 3; i++) answer(ask(), true);
    wait(10);
    const again = ask();
    expect(again.view.prompt).toBe(missed.view.prompt);
    expect(again.redeem).toEqual({ multiplier: 2 });
    expect(amounts(again.offer)).toEqual({
      xp: 20,
      'currency.grant': 100,
      'hollow-knight:shield': 5,
    });

    const xpBefore = store.xp;
    const out = answer(again, true);
    const feedback = find<FeedbackMessage>(out, 'feedback');
    expect(feedback?.redeemed).toEqual({ multiplier: 2 });
    expect(feedback?.rewards).toEqual([{ kind: 'xp', name: 'xp', amount: 20 }]);
    expect(store.xp - xpBefore).toBe(20);
    expect(store.ledger).toEqual([]);
    expect(find<StateMessage>(out, 'state')?.debts).toBe(0);

    // Geo is only claimed once the game applied it.
    const geo = out.find(
      (o) => o.to === 'game' && o.message.type === 'effect' && o.message.name === 'currency.grant',
    )?.message as Effect;
    expect(geo.params).toEqual({ amount: 100 });
    const reward = find<RewardMessage>(
      engine.handleEffectResult({ type: 'effect.result', effectId: geo.id, status: 'applied' }),
      'reward',
    );
    expect(reward).toMatchObject({ amount: 100, status: 'applied', redeemed: true });
  });

  it('a hint still halves the payback', () => {
    const { engine, ask, answer, wait } = setup({ hints: 1 });
    const missed = ask();
    answer(missed, false);
    for (let i = 0; i < 3; i++) answer(ask(), true);
    wait(10);
    const again = ask();
    engine.handleHintRequest(again.id);
    const feedback = find<FeedbackMessage>(answer(again, true), 'feedback');
    expect(feedback?.redeemed).toBeDefined();
    expect(feedback?.rewards).toEqual([{ kind: 'xp', name: 'xp', amount: 10 }]);
  });

  it('wrong again keeps the same debt (no stacking)', () => {
    const { ask, answer, store, wait } = setup();
    const missed = ask();
    answer(missed, false);
    const first = structuredClone(store.ledger);
    for (let i = 0; i < 3; i++) answer(ask(), true);
    wait(10);
    const again = ask();
    expect(again.view.prompt).toBe(missed.view.prompt);
    const feedback = find<FeedbackMessage>(answer(again, false), 'feedback');
    expect(store.ledger).toEqual(first);
    expect(feedback?.held?.rewards).toEqual(first[0]?.heldReward);
  });

  it('keeps at most maxDebts', () => {
    const { ask, answer, store } = setup({ redemption: { ...DEFAULT_REDEMPTION, maxDebts: 2 } });
    for (let i = 0; i < 3; i++) answer(ask(), false);
    expect(store.ledger.map((d) => d.questionId)).toEqual(['q2', 'q3']);
  });

  it('waits the minimum gap: no rote repetition right after the miss', () => {
    const { ask, answer, wait } = setup();
    const missed = ask();
    answer(missed, false);
    for (let i = 0; i < 4; i++) {
      const next = ask();
      expect(next.view.prompt).not.toBe(missed.view.prompt);
      answer(next, true);
    }
    wait(10);
    expect(ask().view.prompt).toBe(missed.view.prompt);
  });

  it('next session: a due question with a debt is asked first among the due ones', () => {
    const store = new MemoryProgressStore();
    const first = setup({ store });
    // Two misses, then both are due the next days.
    answer2(first, false);
    answer2(first, false);
    expect(store.ledger.map((d) => d.questionId)).toEqual(['q1', 'q2']);
    // q2's debt is dropped by hand: q1 keeps its debt, both cards are due.
    store.ledger = store.ledger.filter((d) => d.questionId === 'q1');
    const later = setup({ store, start: new Date('2026-12-15T12:00:00Z') });
    const c = later.ask();
    expect(c.view.prompt).toBe('Statement 1');
    expect(c.redeem).toBeDefined();
  });

  it('a paid-back reward the game refuses stays held', () => {
    const { engine, ask, answer, store, wait } = setup();
    answer(ask(), false);
    for (let i = 0; i < 3; i++) answer(ask(), true);
    wait(10);
    const out = answer(ask(), true);
    expect(store.ledger).toEqual([]);
    const geo = out.find(
      (o) => o.to === 'game' && o.message.type === 'effect' && o.message.name === 'currency.grant',
    )?.message as Effect;
    const back = engine.handleEffectResult({
      type: 'effect.result',
      effectId: geo.id,
      status: 'rejected',
    });
    expect(find<RewardMessage>(back, 'reward')).toMatchObject({ status: 'rejected' });
    expect(store.ledger[0]?.heldReward).toEqual([
      { kind: 'effect', name: 'currency.grant', amount: 50 },
    ]);
    expect(find<StateMessage>(back, 'state')?.debts).toBe(1);
  });

  it('off: nothing is held and screens see no debts', () => {
    const { ask, answer, store } = setup({ redemption: undefined });
    const out = answer(ask(), false);
    expect(find<FeedbackMessage>(out, 'feedback')?.held).toBeUndefined();
    expect(find<StateMessage>(out, 'state')?.debts).toBeUndefined();
    expect(store.ledger).toEqual([]);
  });
});

function answer2(s: ReturnType<typeof setup>, right: boolean) {
  return s.answer(s.ask(), right);
}
