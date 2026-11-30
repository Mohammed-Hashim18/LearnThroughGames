import { describe, expect, it } from 'vitest';
import { type Snippet, searchSnippets } from './search.ts';

const pack: Snippet[] = [
  {
    source: 'Water cycle · Remember',
    text: 'Rain falls when tiny water drops in clouds join and get too heavy.',
  },
  { source: 'Water cycle · Did you know', text: 'Most of Earth is covered by salty ocean water.' },
  { source: 'Fact', text: 'The Sun heats water so it evaporates into the air.' },
  {
    source: 'دورة الماء',
    text: 'ينزل المطر عندما تتجمع قطرات الماء الصغيرة في الغيوم وتصبح ثقيلة.',
  },
];

describe('searchSnippets', () => {
  it('finds the snippet about the asked topic first', () => {
    expect(
      searchSnippets(pack, 'What do my notes say about where rain comes from?')[0]?.text,
    ).toContain('Rain falls');
    expect(searchSnippets(pack, 'why is the ocean salty')[0]?.text).toContain('salty');
    expect(searchSnippets(pack, 'evaporation')[0]?.text).toContain('evaporates');
  });

  it('finds Arabic, with or without the article', () => {
    expect(searchSnippets(pack, 'من وين يجي مطر؟')[0]?.source).toBe('دورة الماء');
    expect(searchSnippets(pack, 'الغيوم')[0]?.source).toBe('دورة الماء');
  });

  it('finds nothing for unrelated or empty questions', () => {
    expect(searchSnippets(pack, 'who won the football match')).toEqual([]);
    expect(searchSnippets(pack, 'what is it')).toEqual([]);
  });

  it('returns at most the limit', () => {
    expect(searchSnippets(pack, 'water', 2)).toHaveLength(2);
  });
});
