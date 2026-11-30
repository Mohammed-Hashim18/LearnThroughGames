import type { Question } from '@game-learning/content';
import type { GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore, type Outbound } from './engine.ts';
import { BossBreather, type BossBreatherOptions } from './mechanics.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'Bones are hard.',
    answer: true,
    explanation: '',
    difficulty: 1,
  },
  {
    id: 'q2',
    type: 'true-false',
    factIds: ['f2'],
    prompt: 'The sun is cold.',
    answer: false,
    explanation: '',
    difficulty: 1,
  },
];

const hello = (effects: string[] = ['hollow-knight:shield']): GameHello => ({
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'hk', name: 'HK', version: '0' },
  game: { id: 'hk', name: 'HK' },
  capabilities: { events: ['player.died', 'boss.started', 'boss.ended'], effects },
});

let n = 0;
const event = (name: string, data?: Record<string, unknown>): GameEvent => ({
  type: 'event',
  id: `e${++n}`,
  name,
  at: new Date().toISOString(),
  ...(data ? { data } : {}),
});

function setup(options: BossBreatherOptions = {}, effects?: string[]) {
  let now = new Date('2026-11-28T12:00:00Z');
  const breather = new BossBreather({ gapMs: 1_000, ...options });
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [breather],
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => now,
  });
  engine.gameConnected(hello(effects));
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  const send = (name: string, data?: Record<string, unknown>) =>
    engine.handleGameEvent('hk', event(name, data));
  /** One fight: the boss appears, then the Knight dies a little later. */
  const dieTo = (boss: string) => {
    send('boss.started', { enemy: boss });
    advance(20_000);
    send('player.died');
    advance(5_000);
  };
  /** Ticks until a question comes (or gives up). */
  const nextQuestion = () => {
    for (let i = 0; i < 10; i++) {
      advance(1_000);
      const out = engine.tick();
      const challenge = out.find((o) => o.message.type === 'challenge');
      if (challenge)
        return challenge.message as Extract<Outbound['message'], { type: 'challenge' }>;
    }
    return undefined;
  };
  const answer = (right: boolean) => {
    const active = engine.activeChallenge;
    if (!active) throw new Error('no question on screen');
    const q = questions.find((x) => x.prompt === (active.view as { prompt: string }).prompt);
    const correct = q?.type === 'true-false' ? q.answer : true;
    return engine.handleAnswer({
      type: 'answer',
      challengeId: active.id,
      answer: { kind: 'boolean', value: right ? correct : !correct },
    });
  };
  return { engine, breather, advance, send, dieTo, nextQuestion, answer };
}

const effectsIn = (out: Outbound[]) =>
  out.filter((o) => o.message.type === 'effect').map((o) => o.message);

describe('Boss breather', () => {
  it('counts deaths to the same boss and starts after the third', () => {
    const t = setup();
    t.dieTo('Hornet');
    t.dieTo('Hornet');
    expect(t.breather.deathsTo('Hornet')).toBe(2);
    expect(t.nextQuestion()).toBeUndefined();
    t.dieTo('Hornet');
    const first = t.nextQuestion();
    expect(first?.reason).toBe('boss-breather');
  });

  it('keeps separate counts per boss and ignores deaths far from any boss', () => {
    const t = setup();
    t.dieTo('Hornet');
    t.dieTo('False Knight');
    t.send('player.died'); // no boss around
    expect(t.breather.deathsTo('Hornet')).toBe(1);
    expect(t.breather.deathsTo('False Knight')).toBe(1);
  });

  it('does not count a death long after the boss appeared', () => {
    const t = setup({ windowMs: 60_000 });
    t.send('boss.started', { enemy: 'Hornet' });
    t.advance(2 * 60_000);
    t.send('player.died');
    expect(t.breather.deathsTo('Hornet')).toBe(0);
  });

  it('beating the boss clears its count', () => {
    const t = setup();
    t.dieTo('Hornet');
    t.dieTo('Hornet');
    t.send('boss.started', { enemy: 'Hornet' });
    t.send('boss.ended', { enemy: 'Hornet' });
    expect(t.breather.deathsTo('Hornet')).toBe(0);
  });

  it('asks the questions one after another, then readies a shield for the next try', () => {
    const t = setup({ questions: 3, shieldSeconds: 10 });
    for (let i = 0; i < 3; i++) t.dieTo('Hornet');
    for (const right of [true, false, true]) {
      expect(t.nextQuestion()?.reason).toBe('boss-breather');
      t.answer(right);
    }
    expect(t.nextQuestion()).toBeUndefined();
    expect(t.breather.shieldReadyFor('Hornet')).toBe(true);

    const out = t.send('boss.started', { enemy: 'Hornet' });
    expect(effectsIn(out)).toEqual([
      expect.objectContaining({ name: 'hollow-knight:shield', params: { amount: 10 } }),
    ]);
    // Only once.
    t.advance(30_000);
    t.send('player.died');
    expect(effectsIn(t.send('boss.started', { enemy: 'Hornet' }))).toEqual([]);
  });

  it('gives no shield when most breather answers are wrong', () => {
    const t = setup({ questions: 3 });
    for (let i = 0; i < 3; i++) t.dieTo('Hornet');
    for (const right of [true, false, false]) {
      t.nextQuestion();
      t.answer(right);
    }
    expect(t.breather.shieldReadyFor('Hornet')).toBe(false);
    expect(effectsIn(t.send('boss.started', { enemy: 'Hornet' }))).toEqual([]);
  });

  it('ends the breather when a question is put off, counting what was answered', () => {
    const t = setup({ questions: 2 });
    for (let i = 0; i < 3; i++) t.dieTo('Hornet');
    t.nextQuestion();
    t.answer(true);
    const second = t.nextQuestion();
    expect(second).toBeDefined();
    if (second) t.engine.handleDismiss(second.id);
    expect(t.nextQuestion()).toBeUndefined();
    // 1 of 2 right is not most: no shield, and a new breather can start later.
    expect(t.breather.shieldReadyFor('Hornet')).toBe(false);
    for (let i = 0; i < 3; i++) t.dieTo('Hornet');
    expect(t.nextQuestion()?.reason).toBe('boss-breather');
  });

  it('asks for no shield when the game cannot apply one', () => {
    const t = setup({ questions: 1 }, []);
    for (let i = 0; i < 3; i++) t.dieTo('Hornet');
    t.nextQuestion();
    t.answer(true);
    expect(effectsIn(t.send('boss.started', { enemy: 'Hornet' }))).toEqual([]);
  });

  it('reports the shield result to the screens like any reward', () => {
    const t = setup({ questions: 1, shieldSeconds: 8 });
    for (let i = 0; i < 3; i++) t.dieTo('Hornet');
    t.nextQuestion();
    t.answer(true);
    const [effect] = effectsIn(t.send('boss.started', { enemy: 'Hornet' }));
    expect(effect).toBeDefined();
    const out = t.engine.handleEffectResult({
      type: 'effect.result',
      effectId: (effect as { id: string }).id,
      status: 'applied',
    });
    expect(out.map((o) => o.message)).toEqual([
      expect.objectContaining({
        type: 'reward',
        name: 'hollow-knight:shield',
        amount: 8,
        status: 'applied',
      }),
    ]);
  });
});
