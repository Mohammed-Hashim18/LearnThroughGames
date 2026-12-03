import { describe, expect, it } from 'vitest';
import { DEFAULT_WAKE_WORDS, matchWake, wakePhrases } from './wake.ts';

describe('matchWake', () => {
  it('hears the wake phrase and keeps what came after it', () => {
    expect(matchWake('Hey buddy, why is the sky blue?')).toEqual({
      matched: true,
      rest: 'why is the sky blue',
    });
    expect(matchWake('Hey Buddy.')).toEqual({ matched: true, rest: '' });
    expect(matchWake('um, hey buddy quiz me')).toEqual({ matched: true, rest: 'quiz me' });
  });

  it('allows small mistakes from the speech model', () => {
    expect(matchWake('Hey budy!').matched).toBe(true);
    expect(matchWake('hey buddi').matched).toBe(true);
    expect(matchWake('heybuddy what now').rest).toBe('what now');
  });

  it('hears Arabic, with or without a space and diacritics', () => {
    expect(matchWake('يا رفيق، ليش السماء زرقاء؟')).toEqual({
      matched: true,
      rest: 'ليش السماء زرقاء',
    });
    expect(matchWake('يارفيق').matched).toBe(true);
    expect(matchWake('يَا رَفِيقُ').matched).toBe(true);
  });

  it('ignores other speech', () => {
    expect(matchWake('I need to beat this boss').matched).toBe(false);
    expect(matchWake('hey there buddy').matched).toBe(false);
    expect(matchWake('').matched).toBe(false);
    expect(matchWake('the body is made of cells').matched).toBe(false);
    // Too far into the sentence: not a call.
    expect(matchWake('so then I said to my friend hey buddy').matched).toBe(false);
  });

  it('uses the player’s own phrases when set', () => {
    expect(wakePhrases('')).toEqual(DEFAULT_WAKE_WORDS);
    const own = wakePhrases('hey nova, يا نجم');
    expect(matchWake('Hey Nova, help', own)).toEqual({ matched: true, rest: 'help' });
    expect(matchWake('يا نجم', own).matched).toBe(true);
    expect(matchWake('hey buddy', own).matched).toBe(false);
  });
  it('hears what Whisper tiny often writes for "buddy"', () => {
    expect(matchWake('Hey body!').matched).toBe(true);
    expect(matchWake('Hey, Bady.').matched).toBe(true);
    expect(matchWake('Okay buddy, quiz me').rest).toBe('quiz me');
  });
});
