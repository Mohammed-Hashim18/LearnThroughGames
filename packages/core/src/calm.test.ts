import type { Question } from '@game-learning/content';
import type { GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import {
  DeathRecovery,
  EventQuestions,
  type Mechanic,
  TimedQuestions,
  WarmUp,
} from './mechanics.ts';
import type { PacingOptions } from './pacing.ts';

// Calm-moment timing, the hourly budget and backing off after "Later", through the engine.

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
];

const events = ['player.died', 'player.rested', 'area.entered', 'boss.started'];
const calmHello: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'hk', name: 'HK', version: '0' },
  game: { id: 'hk', name: 'HK' },
  capabilities: { events: [...events, 'player.calm', 'player.busy'], effects: [] },
};
const plainHello: GameHello = {
  ...calmHello,
  integration: { id: 'sim', name: 'Sim', version: '0' },
  capabilities: { events, effects: [] },
};

let n = 0;
const event = (name: string): GameEvent => ({
  type: 'event',
  id: `e${++n}`,
  name,
  at: new Date().toISOString(),
});

function setup(mechanics: Mechanic[], pacing: Partial<PacingOptions> = {}, hello = calmHello) {
  let now = new Date('2026-11-28T12:00:00Z');
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics,
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => now,
    pacing,
  });
  engine.gameConnected(hello);
  const id = hello.integration.id;
  const challenges = (out: ReturnType<Engine['tick']>) =>
    out.filter((o) => o.message.type === 'challenge').map((o) => o.message);
  return {
    engine,
    challenges,
    send: (name: string) => engine.handleGameEvent(id, event(name)),
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    dismiss: () => {
      const active = engine.activeChallenge;
      return active ? engine.handleDismiss(active.id) : [];
    },
  };
}

const MIN = 60_000;

describe('calm moments', () => {
  it('a timer question waits while the player is busy and comes when calm', () => {
    const t = setup([new TimedQuestions({ everyMs: 5 * MIN })]);
    t.engine.tick(); // starts the clock
    t.send('player.busy');
    t.advance(5 * MIN);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
    t.advance(20_000);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
    const calm = t.challenges(t.send('player.calm'));
    expect(calm[0]).toMatchObject({ reason: 'timer' });
  });

  it('drops the waiting question after calmMaxWaitSeconds', () => {
    const t = setup([new TimedQuestions({ everyMs: 5 * MIN })], { calmMaxWaitMs: 60_000 });
    t.engine.tick();
    t.send('player.busy');
    t.advance(5 * MIN);
    t.engine.tick(); // the timer fires; the question waits
    t.advance(61_000);
    expect(t.challenges(t.engine.tick())).toHaveLength(0); // dropped
    expect(t.challenges(t.send('player.calm'))).toHaveLength(0); // and does not come back
  });

  it('asks anyway after the longest wait with calmFallback "ask"', () => {
    const t = setup([new TimedQuestions({ everyMs: 5 * MIN })], {
      calmMaxWaitMs: 60_000,
      calmFallback: 'ask',
    });
    t.engine.tick();
    t.send('player.busy');
    t.advance(5 * MIN);
    t.engine.tick();
    t.advance(60_000);
    expect(t.challenges(t.engine.tick())[0]).toMatchObject({ reason: 'timer' });
  });

  it('a new area waits too; death, bench and before-boss stay immediate', () => {
    const t = setup([
      new EventQuestions({ id: 'area', events: ['area.entered'], cooldownMs: 0, interrupts: true }),
      new EventQuestions({ id: 'boss', events: ['boss.started'], cooldownMs: 0 }),
      new EventQuestions({ id: 'bench', events: ['player.rested'], cooldownMs: 0 }),
      new DeathRecovery({ cooldownMs: 0 }),
    ]);
    t.send('player.busy');
    expect(t.challenges(t.send('area.entered'))).toHaveLength(0);
    for (const name of ['boss.started', 'player.rested', 'player.died']) {
      expect(t.challenges(t.send(name))).toHaveLength(1);
      t.dismiss();
    }
  });

  it('never stacks: a question asked meanwhile stands in for the waiting one', () => {
    const t = setup([
      new EventQuestions({ id: 'area', events: ['area.entered'], cooldownMs: 0, interrupts: true }),
      new DeathRecovery({ cooldownMs: 0 }),
    ]);
    t.send('player.busy');
    t.send('area.entered'); // waits
    expect(t.challenges(t.send('player.died'))).toHaveLength(1);
    t.engine.handleAnswer({
      type: 'answer',
      challengeId: t.engine.activeChallenge?.id ?? '',
      answer: { kind: 'boolean', value: true },
    });
    expect(t.challenges(t.send('player.calm'))).toHaveLength(0);
  });

  it('the waiting question is dropped when the player goes back to the menu', () => {
    const hello = {
      ...calmHello,
      capabilities: {
        ...calmHello.capabilities,
        events: [...calmHello.capabilities.events, 'play.started', 'play.stopped'],
      },
    };
    const t = setup([new TimedQuestions({ everyMs: MIN })], {}, hello);
    t.send('play.started');
    t.engine.tick();
    t.send('player.busy');
    t.advance(MIN);
    t.engine.tick(); // waits
    t.send('play.stopped');
    t.send('play.started');
    expect(t.challenges(t.send('player.calm'))).toHaveLength(0);
  });

  it('games that do not report calm moments behave exactly as before', () => {
    const t = setup([new TimedQuestions({ everyMs: MIN })], {}, plainHello);
    t.engine.tick();
    t.send('player.busy'); // not declared: ignored
    t.advance(MIN);
    expect(t.challenges(t.engine.tick())).toHaveLength(1);
  });

  it('waitForCalm false asks at once', () => {
    const t = setup([new TimedQuestions({ everyMs: MIN })], { waitForCalm: false });
    t.engine.tick();
    t.send('player.busy');
    t.advance(MIN);
    expect(t.challenges(t.engine.tick())).toHaveLength(1);
  });

  it('the warm-up waits for a calm moment', () => {
    const t = setup([new WarmUp({ questions: 1 })]);
    t.send('player.busy');
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
    t.send('player.calm');
    expect(t.challenges(t.engine.tick())).toHaveLength(1);
  });
});

describe('question budget', () => {
  it('asks at most maxQuestionsPerHour across all moments', () => {
    const t = setup([new DeathRecovery({ cooldownMs: 0 })], { maxQuestionsPerHour: 2 });
    for (let i = 0; i < 2; i++) {
      expect(t.challenges(t.send('player.died'))).toHaveLength(1);
      t.dismiss();
      t.advance(MIN);
    }
    expect(t.challenges(t.send('player.died'))).toHaveLength(0);
    t.advance(58 * MIN); // the first one is now an hour old
    expect(t.challenges(t.send('player.died'))).toHaveLength(1);
  });

  it('does not count the warm-up', () => {
    const t = setup(
      [new WarmUp({ questions: 2, gapMs: 0 }), new DeathRecovery({ cooldownMs: 0 })],
      {
        maxQuestionsPerHour: 1,
      },
    );
    for (let i = 0; i < 2; i++) {
      expect(t.challenges(t.engine.tick())[0]).toMatchObject({ reason: 'warm-up' });
      t.dismiss();
    }
    expect(t.challenges(t.send('player.died'))).toHaveLength(1);
  });
});

describe('backing off after "Later"', () => {
  it('3 skips in 10 minutes: says so once, then cooldowns are doubled for 15 minutes', () => {
    const t = setup([new DeathRecovery({ cooldownMs: MIN })], { backOffOnSkip: true });
    const notices = (out: ReturnType<Engine['tick']>) =>
      out.filter((o) => o.message.type === 'notice').map((o) => o.message);
    for (let i = 0; i < 3; i++) {
      expect(t.challenges(t.send('player.died'))).toHaveLength(1);
      const out = t.dismiss();
      expect(notices(out)).toHaveLength(i === 2 ? 1 : 0);
      t.advance(MIN);
    }
    expect(notices(t.dismiss())).toHaveLength(0);
    // Now the 1-minute cooldown is 2 minutes.
    expect(t.challenges(t.send('player.died'))).toHaveLength(0);
    t.advance(MIN);
    expect(t.challenges(t.send('player.died'))).toHaveLength(1);
    t.dismiss(); // a skip during the back-off: no second notice, no longer back-off
    // After 15 minutes the cooldown is back to normal.
    t.advance(15 * MIN);
    expect(t.challenges(t.send('player.died'))).toHaveLength(1);
    t.dismiss();
    t.advance(MIN);
    expect(t.challenges(t.send('player.died'))).toHaveLength(1);
  });

  it('is off unless backOffOnSkip', () => {
    const t = setup([new DeathRecovery({ cooldownMs: MIN })]);
    for (let i = 0; i < 4; i++) {
      expect(t.challenges(t.send('player.died'))).toHaveLength(1);
      expect(t.dismiss().some((o) => o.message.type === 'notice')).toBe(false);
      t.advance(MIN);
    }
  });

  it('doubles the timer too', () => {
    const t = setup(
      [new DeathRecovery({ cooldownMs: 0 }), new TimedQuestions({ everyMs: 5 * MIN })],
      { backOffOnSkip: true },
    );
    t.engine.tick();
    for (let i = 0; i < 3; i++) {
      t.send('player.died');
      t.dismiss();
    }
    t.advance(5 * MIN);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
    t.advance(5 * MIN);
    expect(t.challenges(t.engine.tick())).toHaveLength(1);
  });
});
