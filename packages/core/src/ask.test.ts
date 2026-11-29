import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Fact, Lesson, PackManifest } from '@game-learning/content';
import { describe, expect, it } from 'vitest';
import { type AskResult, askNotes, askOwnAiPrompt, buildAskIndex, highlight } from './ask.ts';

const examples = resolve(import.meta.dirname, '../../../content/examples');
const json = (...path: string[]) => JSON.parse(readFileSync(join(examples, ...path), 'utf8'));

function examplePack(id: string) {
  let lessons: Lesson[] = [];
  try {
    lessons = readdirSync(join(examples, id, 'lessons'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => json(id, 'lessons', f) as Lesson);
  } catch {
    // packs without lessons (facts only)
  }
  return buildAskIndex({
    lessons,
    facts: json(id, 'facts.json') as Fact[],
    manifest: json(id, 'pack.json') as PackManifest,
  });
}

const marked = (result: AskResult) =>
  result.found ? result.best.snippet.map((h) => (h.hit ? `[${h.text}]` : h.text)).join('') : '';

const fixture = buildAskIndex({
  lessons: [
    {
      id: 'l1',
      unitId: 'u1',
      sourceLessonId: 'l1',
      keyWords: [],
      title: 'Animals at night',
      sections: [
        {
          kind: 'explain',
          title: 'Bats',
          body: 'Bats sleep in the day. **Bats hang upside down** because their legs are too weak to stand. Hanging also lets them fly away fast.',
          factIds: ['f1'],
        },
        {
          kind: 'explain',
          title: 'Owls',
          body: 'Owls hunt at night. They can turn their heads very far.',
          factIds: ['f2'],
        },
      ],
    },
    {
      id: 'l2',
      unitId: 'u1',
      sourceLessonId: 'l2',
      keyWords: [],
      title: 'حيوانات الليل',
      sections: [
        {
          kind: 'explain',
          title: 'الخُفّاش',
          body: 'يَنامُ الخُفّاشُ في النَّهارِ. تَتَدَلّى الخَفافيشُ رُؤوسُها إلى الأَسفَلِ لِأَنَّ أَرجُلَها ضَعيفةٌ.',
          factIds: ['f3'],
        },
      ],
    },
  ],
  facts: [
    {
      id: 'f2',
      unitId: 'u1',
      lessonId: 'l1',
      statement: 'Owls hunt at night.',
      kind: 'fact',
      pages: [1],
      importance: 'core',
    },
  ],
});

describe('ask the companion: search', () => {
  it('answers an English question with the best sentence and its source', () => {
    const result = askNotes(fixture, 'Why do bats hang upside down?');
    expect(result.found).toBe(true);
    if (!result.found) return;
    expect(result.best.source).toEqual({
      lessonId: 'l1',
      lessonTitle: 'Animals at night',
      sectionTitle: 'Bats',
    });
    expect(marked(result)).toBe(
      '[Bats] [hang] [upside] [down] because their legs are too weak to stand.',
    );
    expect(result.best.section?.body).toContain('**Bats hang upside down**');
  });

  it('answers an Arabic question without vowel marks against vowelled notes', () => {
    const result = askNotes(fixture, 'لماذا تتدلى الخفافيش؟');
    expect(result.found).toBe(true);
    if (!result.found) return;
    expect(result.best.source.sectionTitle).toBe('الخُفّاش');
    expect(marked(result)).toContain('[تَتَدَلّى] [الخَفافيشُ]');
  });

  it('matches an Arabic broken plural in the question with the singular in the notes', () => {
    const index = buildAskIndex({
      lessons: [
        {
          id: 'b1',
          unitId: 'u1',
          sourceLessonId: 'b1',
          keyWords: [],
          title: 'جسم الإنسان',
          sections: [
            {
              kind: 'explain',
              title: 'القلب',
              body: 'يَضُخُّ القَلبُ الدَّمَ إلى الجِسمِ كُلِّه.',
              factIds: ['b1'],
            },
            {
              kind: 'explain',
              title: 'الرئتان',
              body: 'تَأخُذُ الرِّئَتانِ الهَواءَ.',
              factIds: ['b2'],
            },
          ],
        },
      ],
      facts: [],
    });
    const result = askNotes(index, 'ما الذي يضخ الدم في القلوب؟');
    expect(result.found).toBe(true);
    if (!result.found) return;
    expect(result.best.source.sectionTitle).toBe('القلب');
    expect(marked(result)).toContain('[القَلبُ]');
  });

  it('says honestly when the notes do not have it, with the closest topics', () => {
    const result = askNotes(fixture, 'How do volcanoes erupt?');
    expect(result.found).toBe(false);
    if (result.found) return;
    expect(result.closest.length).toBeGreaterThanOrEqual(2);
    expect(result.closest.length).toBeLessThanOrEqual(3);
  });

  it('finds nothing to search in a question of only common words', () => {
    expect(askNotes(fixture, 'why? how?')).toMatchObject({ found: false, empty: true });
  });

  it('does not offer the same place twice', () => {
    const result = askNotes(fixture, 'owls hunt at night');
    expect(result.found).toBe(true);
    if (!result.found) return;
    const places = [result.best, ...result.more].map((h) => h.section?.title ?? h.id);
    expect(new Set(places).size).toBe(places.length);
  });

  it('highlights matched words only', () => {
    expect(highlight('Bats hang. Owls fly.', new Set(['hang']))).toEqual([
      { text: 'Bats ' },
      { text: 'hang', hit: true },
      { text: '. Owls fly.' },
    ]);
  });
});

describe('ask the companion: example packs', () => {
  const water = examplePack('notes-sample');
  const solar = examplePack('solar-system');
  const animals = examplePack('arabic-animals');

  it.each([
    ['What makes evaporation faster?', 'What Makes Evaporation Faster?'],
    ['what is precipitation', 'Water Falls Down: Precipitation'],
    ['Why does a puddle disappear?', 'Where Does the Puddle Go?'],
  ])('notes-sample: %s', (question, section) => {
    const result = askNotes(water, question);
    expect(result.found && result.best.source.sectionTitle).toBe(section);
  });

  it('solar-system (facts only): the lesson title is the source', () => {
    const result = askNotes(solar, 'Which planet is the largest?');
    expect(result.found).toBe(true);
    if (!result.found) return;
    expect(result.best.text).toBe('Jupiter is the largest planet.');
    expect(result.best.source.lessonTitle).toBe('The Sun and its planets');
    expect(result.best.section).toBeUndefined();
  });

  it.each([
    ['لماذا لا تغوص أقدام الجمل في الرمل؟', 'عريضة'],
    ['ماذا يخزن سنام الجمل؟', 'الدهون'],
    ['كيف تتنفس الحيتان؟', 'تَتَنَفَّسُ'],
    ['لماذا العنكبوت ليس حشرة', 'العنكبوت'],
  ])('arabic-animals: %s', (question, word) => {
    const result = askNotes(animals, question);
    expect(result.found).toBe(true);
    if (!result.found) return;
    expect(result.best.text).toContain(word);
  });

  it('a question about something not in the notes gets the closest topics', () => {
    for (const [index, question] of [
      [water, 'why do bats hang upside down?'],
      [animals, 'لماذا تتدلى الخفافيش رأسا على عقب؟'],
      [solar, 'how hot is mars'],
    ] as const) {
      const result = askNotes(index, question);
      expect(result.found, question).toBe(false);
      if (!result.found) expect(result.closest.length, question).toBeGreaterThan(0);
    }
  });
});

describe('ask your own AI: the prompt', () => {
  it('holds the question and the passages, grounded in the notes', () => {
    const prompt = askOwnAiPrompt({
      question: 'Why do bats hang upside down?',
      language: 'ar',
      packTitle: 'Night animals',
      passages: [
        { source: { lessonTitle: 'Animals at night', sectionTitle: 'Bats' }, text: 'Bats hang.' },
      ],
    });
    expect(prompt).toContain('My question: Why do bats hang upside down?');
    expect(prompt).toContain('[1] Animals at night › Bats\nBats hang.');
    expect(prompt).toContain('Arabic');
    expect(prompt).toContain('ONLY my study notes');
  });
});
