import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAsk } from './ask.ts';

const examples = resolve(import.meta.dirname, '../../../../content/examples');

function asker(pack: string, ownAi = false) {
  const logs: string[] = [];
  const ask = createAsk({
    packDir: () => resolve(examples, pack),
    language: () => 'en',
    ownAi: () => ownAi,
    log: (m) => logs.push(m),
  });
  return { ask, logs };
}

describe('ask the companion in the app', () => {
  it('answers from the pack being studied and builds the index once', async () => {
    const { ask, logs } = asker('notes-sample', true);
    const first = await ask.ask('How do clouds form?');
    expect(first).toMatchObject({ found: true, language: 'en', ownAi: true });
    await ask.ask('What makes evaporation faster?');
    expect(logs.filter((l) => l.startsWith('ask: indexed'))).toHaveLength(1);
  });

  it('answers Arabic questions from the Arabic example pack', async () => {
    const { ask } = asker('arabic-animals');
    const reply = await ask.ask('لماذا لا تغوص أقدام الجمل في الرمل؟');
    expect(reply.found).toBe(true);
    if (reply.found) expect(reply.best.source.lessonTitle).toBe('حيوانات البر والصحراء');
  });

  it('cuts very long questions', async () => {
    const { ask } = asker('solar-system');
    const reply = await ask.ask('planet '.repeat(500));
    expect(reply.question.length).toBeLessThanOrEqual(300);
  });

  it('the own-AI prompt holds the question and the whole section found', async () => {
    const { ask } = asker('notes-sample');
    const prompt = await ask.prompt('What makes evaporation faster?');
    expect(prompt).toContain('My question: What makes evaporation faster?');
    expect(prompt).toContain('Water on Earth and Evaporation › What Makes Evaporation Faster?');
    expect(prompt).toContain('"Example: The Water Cycle (from notes)"');
    expect(prompt).toContain('Water evaporates faster when it is warm');
  });
});
