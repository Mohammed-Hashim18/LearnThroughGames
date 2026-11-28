import { describe, expect, it } from 'vitest';
import { DEFAULT_TRIGGERS, mechanicsFor } from './create.ts';
import { PRESETS, Settings } from './settings.ts';

describe('boss breather settings', () => {
  it('is on by default: 3 deaths, 3 questions, a 10 s shield', () => {
    const s = Settings.parse({});
    expect([s.bossBreatherDeaths, s.bossBreatherQuestions, s.bossBreatherShieldSeconds]).toEqual([
      3, 3, 10,
    ]);
    expect(mechanicsFor(DEFAULT_TRIGGERS).map((m) => m.id)).toContain('boss-breather');
  });

  it('0 deaths turns it off', () => {
    const ids = mechanicsFor({ ...DEFAULT_TRIGGERS, bossBreatherDeaths: 0 }).map((m) => m.id);
    expect(ids).not.toContain('boss-breather');
  });

  it('comes sooner for children and gives no shield in Hardcore', () => {
    expect(PRESETS.child.bossBreatherDeaths).toBe(2);
    expect(PRESETS.hardcore.bossBreatherShieldSeconds).toBe(0);
  });
});
