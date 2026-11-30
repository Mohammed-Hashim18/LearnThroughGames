import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkPin, clearPin, hasPin, pinWaitSeconds, setPin, tryPin } from './lock.ts';

let home: string;
const previous = process.env.GAME_LEARNING_HOME;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'gl-lock-'));
  process.env.GAME_LEARNING_HOME = home;
});
afterEach(() => {
  if (previous === undefined) delete process.env.GAME_LEARNING_HOME;
  else process.env.GAME_LEARNING_HOME = previous;
});

describe('settings lock', () => {
  // scrypt is slow on purpose; a busy PC (or CI) can need more than the default 5 s.
  it('sets, checks and clears a PIN, storing only a hash', { timeout: 30_000 }, () => {
    expect(hasPin()).toBe(false);
    setPin('2468');
    expect(hasPin()).toBe(true);
    expect(checkPin('2468')).toBe(true);
    expect(checkPin('1234')).toBe(false);
    expect(readFileSync(join(home, 'lock.json'), 'utf8')).not.toContain('2468');
    clearPin();
    expect(hasPin()).toBe(false);
  });

  it('refuses PINs that are not 4 to 8 digits', () => {
    expect(() => setPin('12')).toThrow();
    expect(() => setPin('abcd')).toThrow();
  });

  it('waits after 5 wrong tries in a row, doubling, kept across restarts; a right PIN resets it', {
    timeout: 60_000,
  }, () => {
    expect([4, 5, 6, 7, 20].map(pinWaitSeconds)).toEqual([0, 30, 60, 120, 900]);
    setPin('2468');
    let now = 1_000_000;
    for (let i = 0; i < 4; i++) expect(tryPin('0000', now)).toEqual({ ok: false, waitSeconds: 0 });
    expect(tryPin('0000', now)).toEqual({ ok: false, waitSeconds: 30 });
    // While waiting, even the right PIN is not checked.
    expect(tryPin('2468', now + 10_000)).toEqual({ ok: false, waitSeconds: 20 });
    now += 31_000;
    expect(tryPin('1111', now)).toEqual({ ok: false, waitSeconds: 60 });
    now += 61_000;
    expect(tryPin('2468', now)).toEqual({ ok: true, waitSeconds: 0 });
    expect(tryPin('0000', now)).toEqual({ ok: false, waitSeconds: 0 });
  });
});
