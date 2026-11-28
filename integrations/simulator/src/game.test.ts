import { describe, expect, it } from 'vitest';
import { describeEffect, SIMULATOR_EFFECTS } from './game.ts';

describe('simulator effects', () => {
  it('declares the race sabotages and soul', () => {
    for (const name of [
      'hollow-knight:darkness',
      'hollow-knight:soul.drain',
      'hollow-knight:slow',
      'hollow-knight:soul.grant',
    ])
      expect(SIMULATOR_EFFECTS).toContain(name);
  });

  it('prints what a real game would do', () => {
    expect(describeEffect('hollow-knight:darkness', { seconds: 10 })).toContain(
      'DARKNESS for 10 s',
    );
    expect(describeEffect('hollow-knight:slow', { seconds: 8, factor: 0.7 })).toContain('x0.7');
    expect(describeEffect('other', { a: 1 })).toBe('effect other {"a":1}');
  });
});
