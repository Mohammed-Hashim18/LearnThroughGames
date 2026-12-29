import { describe, expect, it } from 'vitest';
import { t } from './i18n.ts';

describe('overlay translation', () => {
  it.each(['constructor', '__proto__'])('falls back to English for an unknown locale %s', (tag) => {
    expect(t(tag, 'died')).toBe(t('en', 'died'));
  });

  it.each(['constructor', '__proto__', 'toString'])(
    'returns an unknown key verbatim: %s',
    (key) => {
      expect(t('en', key)).toBe(key);
    },
  );
});
