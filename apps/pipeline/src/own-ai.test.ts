import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import { afterEach, describe, expect, it } from 'vitest';
import { type MakePackError, packFromAnswer } from './make-pack.ts';
import {
  extractJson,
  ownAiNotesFit,
  ownAiPrompt,
  ownAiReviewPrompt,
  readOwnAiAnswer,
  readOwnAiReview,
} from './own-ai.ts';

const notes = `## Water
The sun warms the water in seas and rivers, and the water evaporates into vapour.
Vapour rises and cools high in the sky, and it becomes tiny drops that make clouds.
When the drops get heavy, they fall as rain or snow, and the water goes back to the sea.`;

const answer = {
  title: 'The water cycle',
  facts: [
    { lesson: 1, text: 'The sun warms the water and it evaporates.' },
    { lesson: 1, text: 'Clouds are made of tiny drops of water.' },
    { lesson: 2, text: 'Heavy drops fall as rain or snow.' },
  ],
  lessons: [
    {
      title: 'Up into the sky',
      sections: [
        { kind: 'hook', body: 'Where does a puddle go?', facts: [] },
        { kind: 'explain', body: 'The sun warms the water and it evaporates…', facts: [1, 2] },
      ],
      keyWords: [{ term: 'vapour', meaning: 'water as a gas' }],
    },
    {
      title: 'Back down',
      sections: [{ kind: 'story', body: 'Heavy drops fall as rain.', facts: [3] }],
    },
  ],
  questions: [
    {
      type: 'multiple-choice',
      facts: [1],
      prompt: 'What makes water evaporate?',
      choices: ["The sun's heat", 'The wind', 'The moon'],
      answer: 0,
      explanation: 'The sun warms it.',
      difficulty: 1,
      why: {
        reason: 'Heat gives water the energy to become a gas.',
        wrong: ['The sun pulls water like a magnet.', 'Water hides from light.'],
      },
    },
    // A "why" with only one wrong reason is dropped; the question stays.
    {
      type: 'true-false',
      facts: [2],
      prompt: 'Clouds are tiny drops.',
      answer: true,
      why: { reason: 'Vapour cools into drops.', wrong: ['Clouds are smoke.'] },
    },
    { type: 'typed', facts: [3], prompt: 'Heavy drops fall as …?', answers: ['rain'] },
    {
      type: 'ordering',
      facts: [1, 2, 3],
      prompt: 'Put the steps in order.',
      items: ['The sun warms the sea', 'Clouds form', 'Rain falls'],
    },
    {
      type: 'matching',
      facts: [1, 2],
      prompt: 'Match.',
      pairs: [
        { left: 'Vapour', right: 'Water as a gas' },
        { left: 'Cloud', right: 'Tiny drops' },
        { left: 'Rain', right: 'Drops that fall' },
      ],
    },
    // Broken on purpose: the answer is not one of the choices.
    {
      type: 'multiple-choice',
      facts: [2],
      prompt: 'Clouds are made of?',
      choices: ['Drops', 'Smoke', 'Cotton'],
      answer: 5,
    },
  ],
};

/** As a chat would write it: a sentence, a code fence, and a trailing comma. */
const pasted = `Sure! Here is your study pack:\n\n\`\`\`json\n${JSON.stringify(answer, null, 2).replace(/\n}$/, ',\n}')}\n\`\`\`\nGood luck!`;

describe('use your own AI: the prompt', () => {
  it('holds the notes, the language, and the answer format', () => {
    const prompt = ownAiPrompt({ notes, language: 'ar', audience: { grade: 4 } });
    expect(prompt).toContain('The sun warms the water');
    expect(prompt).toContain('Arabic');
    expect(prompt).toContain('grade 4');
    expect(prompt).toContain('"multiple-choice"');
    expect(prompt).toContain('Answer with ONLY the JSON');
  });

  it('says when the notes are too short or too long for one prompt', () => {
    expect(ownAiNotesFit('a few words')).toBe('too-short');
    expect(ownAiNotesFit(notes)).toBe('ok');
    expect(ownAiNotesFit('word '.repeat(3001))).toBe('too-long');
  });
});

describe('use your own AI: reading the answer', () => {
  it('finds the JSON in a chat answer (text around it, a fence, a trailing comma)', () => {
    expect(extractJson(pasted)).toMatchObject({ title: 'The water cycle' });
  });

  it('repairs a key with a missing or mistyped opening quote (seen in real Gemini answers)', () => {
    const slip =
      '{"type": "true-false",\n  .prompt": "Rain falls.", answer": true, "facts": [1,],}';
    expect(extractJson(slip)).toEqual({
      type: 'true-false',
      prompt: 'Rain falls.',
      answer: true,
      facts: [1],
    });
    // Valid JSON is never touched, even when a value looks like a key.
    const valid = '{"text": "a, b\\": c"}';
    expect(extractJson(valid)).toEqual({ text: 'a, b": c' });
  });

  it('turns the answer into facts, lessons and questions, and leaves out a broken question', () => {
    const read = readOwnAiAnswer(pasted, 'en');
    if (!read.ok) throw new Error(read.problem);
    const { facts, lessons, questions, skipped } = read.pack;
    expect(facts.map((f) => f.id)).toEqual(['u1-l1-f01', 'u1-l1-f02', 'u1-l2-f01']);
    expect(lessons.map((l) => l.id)).toEqual(['u1-l1', 'u1-l2']);
    expect(lessons[0]?.sections[1]?.factIds).toEqual(['u1-l1-f01', 'u1-l1-f02']);
    expect(lessons[1]?.sections[0]?.kind).toBe('explain'); // "story" is not a kind we know
    expect(questions.map((q) => q.type)).toEqual([
      'multiple-choice',
      'true-false',
      'typed',
      'ordering',
      'matching',
    ]);
    expect(questions[2]).toMatchObject({ id: 'u1-l2-q01', factIds: ['u1-l2-f01'] });
    expect(questions[0]?.why).toEqual({
      reason: 'Heat gives water the energy to become a gas.',
      wrong: ['The sun pulls water like a magnet.', 'Water hides from light.'],
    });
    expect(questions[1]?.why).toBeUndefined();
    expect(skipped).toEqual(['#6: the right answer is not one of the choices']);
  });

  it('says what is wrong when the answer is not usable', () => {
    expect(readOwnAiAnswer('', 'en')).toMatchObject({ ok: false, problem: 'empty' });
    expect(readOwnAiAnswer('Sorry, I cannot help with that.', 'en')).toMatchObject({
      ok: false,
      problem: 'no-json',
    });
    // The chat stopped in the middle of a long answer.
    expect(readOwnAiAnswer('{"title": "x", "facts": [', 'en')).toMatchObject({
      ok: false,
      problem: 'cut-off',
    });
    expect(readOwnAiAnswer('{"title": "x" "facts": []}', 'en')).toMatchObject({
      ok: false,
      problem: 'bad-json',
    });
    expect(readOwnAiAnswer('{"title": "x", "facts": []}', 'en')).toMatchObject({
      ok: false,
      problem: 'wrong-shape',
    });
  });
});

describe('use your own AI: writing the pack', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('writes a checked pack from the pasted answer, with no AI call', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gl-own-ai-'));
    const packDir = join(dir, 'water');
    const phases: string[] = [];
    const summary = await packFromAnswer({
      dir: packDir,
      id: 'water',
      language: 'en',
      notes,
      answer: pasted,
      onEvent: (e) => {
        if (e.type === 'phase' && e.state === 'done') phases.push(e.phase);
      },
    });
    expect(phases).toEqual(['read', 'facts', 'lessons', 'questions', 'check']);
    expect(summary).toMatchObject({
      title: 'The water cycle',
      lessons: 2,
      facts: 3,
      factsTaught: 3,
      questions: 5,
      removedQuestions: 1,
    });
    const pack = new Pack(packDir);
    expect((await pack.manifest()).units[0]?.lessons.map((l) => l.title)).toEqual([
      'Up into the sky',
      'Back down',
    ]);
    expect(pack.has('lessons', 'u1-l1.md')).toBe(true);
    expect(pack.has('source', 'p001.json')).toBe(true);
  });

  it('writes nothing when the answer is not usable', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gl-own-ai-'));
    const packDir = join(dir, 'broken');
    await expect(
      packFromAnswer({ dir: packDir, id: 'broken', language: 'en', notes, answer: 'no json here' }),
    ).rejects.toMatchObject({ code: 'bad-answer' } satisfies Partial<MakePackError>);
    expect(new Pack(packDir).has('pack.json')).toBe(false);
  });
});

describe('use your own AI: a second opinion', () => {
  const read = readOwnAiAnswer(pasted, 'en');
  if (!read.ok) throw new Error('the test answer must read');
  const { questions } = read.pack;
  const review = JSON.stringify({
    issues: [
      { questionId: 'u1-l2-q01', kind: 'wrong-answer', problem: 'Snow too.', severity: 'high' },
      { questionId: 'u1-l1-q02', kind: 'confusing', problem: 'Say "tiny".', severity: 'low' },
      { questionId: 'u9-l9-q99', kind: 'wrong-answer', problem: 'Not ours.', severity: 'high' },
      { questionId: 'u1-l1-q01', kind: 'made-up kind', problem: '?', severity: 'high' },
    ],
  });

  it('the review prompt has the rules, the notes and the answer keys', () => {
    const prompt = ownAiReviewPrompt(notes, questions);
    expect(prompt).toContain('"several-right"');
    expect(prompt).toContain('The sun warms the water');
    expect(prompt).toContain('u1-l2-q01');
    expect(prompt).toContain('accepted answers: rain');
  });

  it('reads the problems about our questions only', () => {
    const result = readOwnAiReview(
      `Here it is:
${review}`,
      questions,
    );
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.issues.map((i) => i.questionId)).toEqual(['u1-l2-q01', 'u1-l1-q02']);
    expect(readOwnAiReview('No problems found!', questions)).toMatchObject({ problem: 'no-json' });
  });

  it('takes out the questions with a serious problem and keeps the notes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gl-own-ai-'));
    try {
      const summary = await packFromAnswer({
        dir: join(dir, 'water'),
        id: 'water',
        language: 'en',
        notes,
        answer: pasted,
        review,
      });
      expect(summary).toMatchObject({
        questions: 4,
        reviewRemoved: 1,
        questionIssues: { high: 1, low: 1 },
      });
      const kept = await new Pack(join(dir, 'water')).readQuestions();
      expect(kept.map((q) => q.id)).not.toContain('u1-l2-q01');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('use your own AI: photos of the book page', () => {
  it('asks the chat to write down the photos and use only that text', () => {
    const prompt = ownAiPrompt({ notes: '', language: 'ar', photos: true });
    expect(prompt).toContain('photos attached to this message');
    expect(prompt).toContain('"notes": "## The water cycle');
    expect(prompt).not.toContain('The notes:');
    // Typed notes can come with the photos.
    expect(ownAiPrompt({ notes: 'Extra line.', language: 'en', photos: true })).toContain(
      'The typed notes:',
    );
  });

  it('keeps the text the chat read as the source of the pack', async () => {
    const withNotes = JSON.parse(JSON.stringify(answer));
    withNotes.notes = notes;
    const read = readOwnAiAnswer(JSON.stringify(withNotes), 'en');
    expect(read.ok && read.pack.notes).toContain('The sun warms the water');
    const dir = mkdtempSync(join(tmpdir(), 'gl-own-ai-'));
    try {
      const summary = await packFromAnswer({
        dir: join(dir, 'photos'),
        id: 'photos',
        language: 'en',
        notes: '',
        answer: JSON.stringify(withNotes),
      });
      expect(summary.questions).toBe(5);
      expect(new Pack(join(dir, 'photos')).has('source', 'p001.json')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('says so when the chat got no photos', () => {
    expect(readOwnAiAnswer('{"error": "no photos"}', 'en')).toMatchObject({
      ok: false,
      problem: 'no-photos',
    });
  });
});
