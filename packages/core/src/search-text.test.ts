import { describe, expect, it } from 'vitest';
import { normalizeWord, plainText, stemEnglish, termsOf, wordsIn } from './search-text.ts';

describe('search words: Arabic', () => {
  it('removes vowel marks and tatweel and unifies spellings', () => {
    expect(normalizeWord('الحِيتانُ')).toBe('الحيتان');
    expect(normalizeWord('أَسـرع')).toBe('اسرع');
    expect(normalizeWord('إلى')).toBe('الي');
    expect(normalizeWord('آكل')).toBe('اكل');
    expect(normalizeWord('سمكة')).toBe('سمكه');
    expect(normalizeWord('مستشفى')).toBe('مستشفي');
    expect(normalizeWord('٣٠')).toBe('30');
  });

  it('strips the article, joined letters and light suffixes', () => {
    expect(termsOf('الجمل')).toEqual(['جمل']);
    expect(termsOf('والجَمَلُ')).toEqual(['جمل']);
    expect(termsOf('بالرمل')).toEqual(['رمل']);
    expect(termsOf('للأخطبوط')).toEqual(['اخطبوط']);
    expect(termsOf('الحيتان')).toEqual(termsOf('حيتان'));
    expect(termsOf('صغارها')[0]).toBe('صغار');
    expect(termsOf('عينيه')).toEqual(['عين']);
    expect(termsOf('الطيور')).toEqual(termsOf('طيور'));
  });

  it('gives a broken plural and its singular a shared term', () => {
    const meet = (a: string, b: string) => termsOf(a).some((t) => termsOf(b).includes(t));
    const pairs = [
      ['القلوب', 'القلب'],
      ['جبال', 'جبل'],
      ['أقلام', 'قلم'],
      ['الأشجار', 'شجرة'],
      ['مدارس', 'المدرسة'],
      ['الكواكب', 'كوكب'],
      ['رسائل', 'رسالة'],
      ['الحدائق', 'حديقة'],
      ['كتب', 'كتاب'],
    ];
    for (const [plural = '', singular = ''] of pairs) {
      expect(meet(plural, singular), `${plural} ~ ${singular}`).toBe(true);
    }
    // The exact stem stays first, so the same word still matches best.
    expect(termsOf('القلوب')[0]).toBe('قلوب');
    expect(termsOf('القلب')).toEqual(['قلب']);
    // Unrelated words do not meet.
    expect(meet('القلوب', 'الجبال')).toBe(false);
  });

  it('keeps both forms when a first letter may be a prefix', () => {
    // «فراشة» starts with ف but it is part of the word; «وبحر» is و + بحر.
    expect(termsOf('فراشة')[0]).toBe(termsOf('الفراشة')[0]);
    expect(termsOf('وفراشة')).toContain(termsOf('الفراشة')[0]);
  });

  it('skips question words and other common words', () => {
    for (const word of ['لماذا', 'ماذا', 'كيف', 'هل', 'في', 'على', 'إلى', 'وهي', 'التي']) {
      expect(termsOf(word), word).toEqual([]);
    }
  });
});

describe('search words: English', () => {
  it('stems common endings', () => {
    expect(stemEnglish('planets')).toBe(stemEnglish('planet'));
    expect(stemEnglish('bats')).toBe('bat');
    expect(stemEnglish('hanging')).toBe(stemEnglish('hangs'));
    expect(stemEnglish('evaporation')).toBe(stemEnglish('evaporates'));
    expect(stemEnglish('evaporated')).toBe(stemEnglish('evaporate'));
    expect(stemEnglish('biggest')).toBe('big');
    expect(stemEnglish('hopping')).toBe('hop');
    expect(stemEnglish('bodies')).toBe(stemEnglish('body'));
    expect(stemEnglish('glass')).toBe('glass');
    expect(stemEnglish("Earth's".toLowerCase())).toBe('earth');
  });

  it('skips stop words and keeps topic words', () => {
    expect(termsOf('Why')).toEqual([]);
    expect(termsOf('the')).toEqual([]);
    expect(termsOf('does')).toEqual([]);
    expect(termsOf('Down')).toEqual(['down']);
  });
});

describe('search words: text', () => {
  it('finds words with their place, marks included', () => {
    const text = 'الحِيتانُ تَعيشُ. Bats hang!';
    const words = wordsIn(text);
    expect(words.map((w) => w.word)).toEqual(['الحِيتانُ', 'تَعيشُ', 'Bats', 'hang']);
    expect(words[2]).toMatchObject({ start: text.indexOf('Bats'), end: text.indexOf(' hang') });
  });

  it('turns lesson Markdown into plain text', () => {
    expect(plainText('## Title\n- **Water** is [here](x).\n1. _two_')).toBe(
      'Title\nWater is here.\ntwo',
    );
  });
});
