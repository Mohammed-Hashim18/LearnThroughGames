import { describe, expect, it } from 'vitest';
import { checkEffect, HOLLOW_KNIGHT_EFFECTS } from './game.ts';

describe('simulated effects', () => {
  it('declares Lifeblood with the other Hollow Knight rewards', () => {
    expect(HOLLOW_KNIGHT_EFFECTS).toContain('hollow-knight:lifeblood');
  });

  it('applies 1 to 3 Lifeblood masks, like the mod', () => {
    expect(checkEffect('hollow-knight:lifeblood', { masks: 1 })).toBeUndefined();
    expect(checkEffect('hollow-knight:lifeblood', { masks: 3 })).toBeUndefined();
    expect(checkEffect('hollow-knight:lifeblood', { masks: 4 })).toBeDefined();
    expect(checkEffect('hollow-knight:lifeblood', { amount: 1 })).toBeDefined();
  });

  it('needs a positive amount for the other effects', () => {
    expect(checkEffect('hollow-knight:soul.grant', { amount: 99 })).toBeUndefined();
    expect(checkEffect('currency.grant', { amount: 0 })).toBeDefined();
  });
});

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
