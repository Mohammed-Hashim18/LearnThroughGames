import type { PackManifest } from '@game-learning/content';
import { describe, expect, it } from 'vitest';
import { audienceText, DEFAULT_LADDERS, laddersFromEnv, languageName } from './context.ts';

describe('audienceText', () => {
  it('names the pack language so the model does not switch language', () => {
    const manifest = {
      language: 'en',
      subject: 'science',
      audience: { grade: 4, ageRange: '9-10' },
    } as PackManifest;
    expect(audienceText(manifest)).toContain('Write everything in English');
  });

  it('knows Arabic and falls back to the code for unknown tags', () => {
    expect(languageName('ar')).toBe('Arabic');
    expect(languageName('not a tag!')).toBe('not a tag!');
  });
});

describe('laddersFromEnv', () => {
  it.each(['', ' ', ' , , '])('uses default ladders for empty overrides (%j)', (value) => {
    expect(laddersFromEnv({ GL_MODELS_HARD: value, GL_MODELS_EASY: value })).toEqual(
      DEFAULT_LADDERS,
    );
  });

  it('ignores blank GL_MODEL and keeps a valid trimmed ladder override', () => {
    expect(laddersFromEnv({ GL_MODEL: ' ', GL_MODELS_EASY: ' first, second, ' })).toEqual({
      hard: DEFAULT_LADDERS.hard,
      easy: ['first', 'second'],
    });
  });

  it('trims a forced model and gives it priority over both ladders', () => {
    expect(
      laddersFromEnv({ GL_MODEL: ' one ', GL_MODELS_HARD: 'two', GL_MODELS_EASY: 'three' }),
    ).toEqual({
      hard: ['one'],
      easy: ['one'],
    });
  });
});
