import { describe, expect, it } from 'vitest';
import { format, isRtl, LOCALES, langOf, messages, rewardLine } from './index.ts';

/** Every key path in a nested object, e.g. "overlay.correct". */
function paths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    paths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('locales', () => {
  it('has exactly the same keys in every language', () => {
    const reference = paths(LOCALES.en).sort();
    for (const [lang, table] of Object.entries(LOCALES)) {
      expect(paths(table).sort(), lang).toEqual(reference);
    }
  });

  it('keeps the same placeholders in every translation', () => {
    const placeholders = (text: unknown) =>
      typeof text === 'string' ? (text.match(/\{\w+\}/g) ?? []).sort() : [];
    const get = (table: unknown, path: string) =>
      path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], table);
    for (const path of paths(LOCALES.en)) {
      expect(placeholders(get(LOCALES.ar, path)), path).toEqual(
        placeholders(get(LOCALES.en, path)),
      );
    }
  });

  it('has no empty texts', () => {
    for (const table of Object.values(LOCALES)) {
      const get = (path: string) =>
        path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], table);
      for (const path of paths(table)) {
        const value = get(path);
        if (typeof value === 'string') expect(value.trim(), path).not.toBe('');
      }
    }
  });

  it('picks the language from a tag and falls back to English', () => {
    expect(langOf('ar-YE')).toBe('ar');
    expect(langOf('fr')).toBe('en');
    expect(messages('ar').overlay.true).toBe('صح');
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('en-US')).toBe(false);
  });

  it('fills placeholders', () => {
    expect(format('Get {done}/{needed}', { done: 2, needed: 5 })).toBe('Get 2/5');
    expect(format('{missing} stays', {})).toBe('{missing} stays');
  });
});

describe('rewardLine', () => {
  it('names the moment when the reward has a line, else the usual one', () => {
    expect(
      rewardLine('en', { name: 'hollow-knight:soul.grant', amount: 99, line: 'respawn' }),
    ).toBe('Back on your feet with full soul!');
    expect(rewardLine('ar', { name: 'hollow-knight:lifeblood', amount: 1, line: 'streak' })).toBe(
      'دم الحياة لتتابعك!',
    );
    expect(rewardLine('en', { name: 'currency.grant', amount: 25 })).toBe('Here you go: 25 Geo!');
    expect(rewardLine('en', { name: 'currency.grant', amount: 25, line: 'unknown' })).toBe(
      'Here you go: 25 Geo!',
    );
  });
});
