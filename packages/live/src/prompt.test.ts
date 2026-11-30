import { describe, expect, it } from 'vitest';
import { systemPrompt } from './prompt.ts';

describe('systemPrompt', () => {
  it('only the pack language: it speaks it and asks for answers in it', () => {
    const text = systemPrompt({ language: 'ar', languageOnly: true });
    expect(text).toContain('Speak only Arabic, always');
    expect(text).toContain('ask them, in Arabic, to say it in Arabic');
    expect(text).not.toContain('answer in theirs');
  });

  it('without the lock it follows the player', () => {
    const text = systemPrompt({ language: 'en' });
    expect(text).toContain('If the player speaks another language, answer in theirs.');
    expect(text).not.toContain('Speak only');
  });

  it('Arabic packs: it matches short and dialect answers to the choices', () => {
    expect(systemPrompt({ language: 'ar-YE' })).toContain('«صح»');
    expect(systemPrompt({ language: 'en' })).not.toContain('«صح»');
  });

  it('what it may talk about: material only, school (default) or open', () => {
    const material = systemPrompt({ language: 'en', topics: 'material', packTitle: 'Animals' });
    expect(material).toContain('Talk only about "Animals"');
    expect(material).toContain('do not answer it');
    expect(systemPrompt({ language: 'en' })).toContain('school knowledge');
    expect(systemPrompt({ language: 'en', topics: 'open' })).toContain('chat about the game');
    // Always safe for children, whatever the setting.
    for (const topics of ['material', 'school', 'open'] as const) {
      expect(systemPrompt({ language: 'en', topics })).toContain('safe and suitable');
    }
  });
});
