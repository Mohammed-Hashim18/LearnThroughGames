import { describe, expect, it } from 'vitest';
import { core, looksMisspelt, normalizeWord, wordCheck } from './words.ts';

const source =
  'تقع أمريكا الجنوبية جنوب القارة. البحر الأبيض المتوسط بين أوروبا وأفريقيا. ' +
  'الكوكب يدور حول الشمس، والكواكب كثيرة. يكون الجو حارًا. The planets move around the Sun.';

describe('word check', () => {
  it('normalises diacritics, alef forms and the feminine ending', () => {
    expect(normalizeWord('الجَنُوبِيَّة')).toBe('الجنوبيه');
    expect(normalizeWord('أمريكا')).toBe('امريكا');
    expect(core('والكواكب')).toBe('كواكب');
    expect(core('planets')).toBe('planets');
  });

  it('finds the typos the AI made in the tester packs', () => {
    const issues = wordCheck(source, [
      { place: 'u1-l1', text: 'تقع أمريكا السنوبية جنوب القارة.' },
      { place: 'u1-l1-q2', text: 'أين يقع البحر الممتوسط؟' },
    ]);
    expect(issues).toEqual([
      { word: 'السنوبية', near: 'الجنوبية', places: ['u1-l1'] },
      { word: 'الممتوسط', near: 'المتوسط', places: ['u1-l1-q2'] },
    ]);
  });

  it('does not report Arabic forms that differ by a grammar letter, or short words', () => {
    // تكون / يكون, الكواكب / الكوكب, كوكبنا: real words, not typos.
    expect(looksMisspelt('تكون', 'يكون')).toBe(false);
    expect(looksMisspelt('كواكب', 'كوكب')).toBe(false);
    expect(looksMisspelt('معالم', 'عالم')).toBe(false); // a letter added at the start
    const issues = wordCheck(source, [
      { place: 'l', text: 'تكون الكواكب حول الشمس، وكوكبنا يدور. نحن نعيش هنا.' },
    ]);
    expect(issues).toEqual([]);
  });

  it('reports each word once, with every place it appears', () => {
    const issues = wordCheck(source, [
      { place: 'a', text: 'السنوبية' },
      { place: 'b', text: 'السنوبية والسنوبية' },
    ]);
    expect(issues).toHaveLength(2); // «والسنوبية» is written differently, so it is its own line
    expect(issues[0]).toEqual({ word: 'السنوبية', near: 'الجنوبية', places: ['a', 'b'] });
  });

  it('works for English too', () => {
    expect(wordCheck(source, [{ place: 'q', text: 'The plamets move.' }])).toEqual([
      { word: 'plamets', near: 'planets', places: ['q'] },
    ]);
  });
});
