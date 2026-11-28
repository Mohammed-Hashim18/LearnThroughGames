import { describe, expect, it } from 'vitest';
import { CompanionMemory, MEMORY_LIMITS, parseMemory } from './memory.ts';

describe('CompanionMemory', () => {
  it('keeps notes, without repeats, and saves each change', () => {
    const saved: unknown[] = [];
    const memory = new CompanionMemory(
      undefined,
      (d) => saved.push(d),
      () => '2026-11-28',
    );
    expect(memory.note('  Loves   sharks ')).toBe(true);
    expect(memory.note('loves sharks!')).toBe(true);
    expect(memory.note('   ')).toBe(false);
    expect(memory.data.notes).toEqual([{ text: 'loves sharks!', day: '2026-11-28' }]);
    expect(saved).toHaveLength(2);
  });

  it('remembers mistakes until they are answered right', () => {
    const memory = new CompanionMemory();
    memory.mistake('Which organ pumps blood?', '2. Heart');
    memory.mistake('Which organ pumps blood?', '2. Heart');
    expect(memory.data.mistakes).toHaveLength(1);
    memory.right('which organ pumps blood');
    expect(memory.data.mistakes).toHaveLength(0);
  });

  it('keeps only the latest ones', () => {
    const memory = new CompanionMemory();
    for (let i = 0; i < 40; i++) {
      memory.note(`note ${i}`);
      memory.mistake(`question ${i}`, 'a');
    }
    expect(memory.data.notes).toHaveLength(MEMORY_LIMITS.notes);
    expect(memory.data.notes.at(-1)?.text).toBe('note 39');
    expect(memory.data.mistakes).toHaveLength(MEMORY_LIMITS.mistakes);
  });

  it('writes prompt lines only when it remembers something, and forgets on request', () => {
    const memory = new CompanionMemory();
    expect(memory.promptLines()).toEqual([]);
    memory.note('Finds the heart questions hard');
    memory.mistake('Which organ pumps blood?', '2. Heart');
    const lines = memory.promptLines().join('\n');
    expect(lines).toContain('Finds the heart questions hard');
    expect(lines).toContain('Which organ pumps blood?');
    memory.forget();
    expect(memory.promptLines()).toEqual([]);
  });

  it('reads saved data and drops anything broken', () => {
    expect(parseMemory('nonsense')).toEqual({ notes: [], mistakes: [] });
    expect(
      parseMemory({
        notes: [{ text: 'ok', day: '2026-11-01' }, { text: 5 }, null, 'x'],
        mistakes: [{ question: 'Q?', rightAnswer: 'A' }, { rightAnswer: 'no question' }],
      }),
    ).toEqual({
      notes: [{ text: 'ok', day: '2026-11-01' }],
      mistakes: [{ question: 'Q?', rightAnswer: 'A', day: '' }],
    });
  });
});
