import { StandardEvents } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { KEY_EVENTS, SIM_EVENTS, SIM_HELP } from './keys.ts';

describe('simulator keys', () => {
  it('s and e send boss.started and boss.ended (with the boss name)', () => {
    expect(KEY_EVENTS.s).toEqual({ name: 'boss.started', data: { enemy: 'Simulated Boss' } });
    expect(KEY_EVENTS.e?.name).toBe('boss.ended');
  });

  it('announces every event its keys send, all standard names', () => {
    expect(SIM_EVENTS).toEqual(['player.died', 'player.rested', 'boss.started', 'boss.ended']);
    const standard = Object.values(StandardEvents) as string[];
    for (const name of SIM_EVENTS) expect(standard).toContain(name);
  });

  it('the help line lists every key', () => {
    for (const key of Object.keys(KEY_EVENTS)) expect(SIM_HELP).toContain(`${key} =`);
  });
});
