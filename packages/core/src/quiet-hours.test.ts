import type { Question } from '@game-learning/content';
import type { GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, inQuietHours, MemoryProgressStore } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';

const at = (hour: number) => new Date(2026, 10, 27, hour, 30); // local time

describe('quiet hours', () => {
  it('knows when it is quiet, also across midnight', () => {
    const night = { from: 21, to: 7 };
    expect(inQuietHours(at(22), night)).toBe(true);
    expect(inQuietHours(at(3), night)).toBe(true);
    expect(inQuietHours(at(7), night)).toBe(false);
    expect(inQuietHours(at(15), night)).toBe(false);
    const school = { from: 8, to: 14 };
    expect(inQuietHours(at(9), school)).toBe(true);
    expect(inQuietHours(at(14), school)).toBe(false);
    expect(inQuietHours(at(9), { from: 0, to: 0 })).toBe(false);
    expect(inQuietHours(at(9), undefined)).toBe(false);
  });

  it('no questions in quiet hours; they come back after, and when turned off', () => {
    let now = at(22);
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
    const hello: GameHello = {
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: 't',
      integration: { id: 'sim', name: 'Sim', version: '0' },
      game: { id: 'sim', name: 'Sim' },
      capabilities: { events: ['player.died'], effects: [] },
    };
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      store: new MemoryProgressStore(),
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
      clock: () => now,
      quietHours: { from: 21, to: 7 },
    });
    engine.gameConnected(hello);
    let n = 0;
    const died = (): GameEvent => ({
      type: 'event',
      id: `e${++n}`,
      name: 'player.died',
      at: now.toISOString(),
    });
    const asked = () =>
      engine.handleGameEvent('sim', died()).some((o) => o.message.type === 'challenge');

    expect(asked()).toBe(false);
    now = at(8);
    expect(asked()).toBe(true);
    // Turned off at night (settings applied live): questions again.
    engine.handleDismiss(engine.activeChallenge?.id ?? '');
    now = at(23);
    expect(asked()).toBe(false);
    engine.reconfigure({ quietHours: undefined });
    expect(asked()).toBe(true);
  });
});
