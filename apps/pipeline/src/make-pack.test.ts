import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { FakeLlm } from './fake-llm.ts';
import {
  groupPages,
  MakePackError,
  type MakePackEvent,
  makePack,
  PLAN_SYSTEM,
  toMakePackError,
} from './make-pack.ts';
import { FACTS_SYSTEM } from './prompts.ts';

const NOTES = `# The water cycle

## Water on Earth
Most of the Earth is covered by water. Oceans hold most of this water. Fresh water is found in rivers and lakes.

## Evaporation
The Sun heats the water in the oceans. Warm water turns into water vapour. Water vapour rises into the air.

## Clouds and rain
Water vapour cools high in the sky. Cool vapour turns into tiny drops that make clouds. Heavy drops fall as rain.`;

const ARABIC = `## النبات
يحتاج النبات إلى الماء لكي ينمو. تصنع الأوراق الغذاء بمساعدة ضوء الشمس. تمتص الجذور الماء من التربة.
تحمل الساق الماء من الجذور إلى الأوراق. تنتج الأزهار البذور التي تصبح نباتات جديدة. تحتاج البذور إلى الدفء لكي تنبت.`;

const tempDir = () => join(mkdtempSync(join(tmpdir(), 'gl-make-')), 'pack');

describe('makePack', () => {
  it('turns notes into a checked pack with every step of the pipeline', async () => {
    const dir = tempDir();
    const events: MakePackEvent[] = [];
    const summary = await makePack({
      dir,
      id: 'water',
      language: 'en',
      audience: { ageRange: '9-10' },
      source: { kind: 'text', text: NOTES },
      llm: new FakeLlm(),
      onEvent: (e) => events.push(e),
    });

    const phases = events.filter((e) => e.type === 'phase' && e.state === 'done');
    expect(phases.map((e) => e.phase)).toEqual([
      'read',
      'plan',
      'facts',
      'lessons',
      'verify',
      'questions',
      'review',
      'check',
    ]);
    const pack = new Pack(dir);
    const manifest = await pack.manifest();
    expect(manifest.title).toBe('Test pack');
    expect(manifest.audience).toEqual({ ageRange: '9-10' });
    expect(manifest.units[0]?.lessons.map((l) => l.title)).toEqual(['Water on Earth']);
    expect(summary).toMatchObject({ id: 'water', lessons: 1, facts: 9, factsTaught: 9 });
    expect(summary.questions).toBe(19);
    expect(summary.types).toEqual({ 'true-false': 9, 'multiple-choice': 9, ordering: 1 });
    expect(summary.questionIssues).toEqual({ high: 0, low: 0 });
    expect(await readFile(join(dir, 'notes.md'), 'utf8')).toContain('Evaporation');
    expect(existsSync(join(dir, 'lessons', 'u1-l1.md'))).toBe(true);
  });

  it('keeps the person’s title and writes Arabic notes in Arabic', async () => {
    const dir = tempDir();
    const summary = await makePack({
      dir,
      id: 'plants',
      title: 'النبات',
      language: 'ar',
      audience: { grade: 4 },
      source: { kind: 'text', text: ARABIC },
      llm: new FakeLlm(),
    });
    const manifest = await new Pack(dir).manifest();
    expect(manifest).toMatchObject({ title: 'النبات', language: 'ar', audience: { grade: 4 } });
    expect(summary.facts).toBe(6);
    const questions = await new Pack(dir).readQuestions();
    expect(questions.some((q) => q.prompt.includes('ملاحظاتك'))).toBe(true);
  });

  it('takes out questions the review marks as serious', async () => {
    const llm = new FakeLlm({
      reviewIssues: (ids) => [
        { questionId: ids[0], problem: 'wrong key', kind: 'wrong-answer', severity: 'high' },
        { questionId: ids[1], problem: 'wording', kind: 'confusing', severity: 'low' },
      ],
    });
    const dir = tempDir();
    const summary = await makePack({
      dir,
      id: 'water',
      language: 'en',
      source: { kind: 'text', text: NOTES },
      llm,
    });
    expect(summary.removedQuestions).toBe(1);
    expect(summary.questions).toBe(18);
    expect(summary.questionIssues).toEqual({ high: 1, low: 1 });
  });

  it('refuses notes that are too short, and leaves nothing behind', async () => {
    const dir = tempDir();
    const run = makePack({
      dir,
      id: 'x',
      language: 'en',
      source: { kind: 'text', text: 'Too short to learn from.' },
      llm: new FakeLlm(),
    });
    await expect(run).rejects.toMatchObject({ code: 'too-short' });
    expect(existsSync(dir)).toBe(false);
  });

  it('stops at once when cancelled', async () => {
    const dir = tempDir();
    const controller = new AbortController();
    const llm = new FakeLlm({ delayMs: 50 });
    const run = makePack({
      dir,
      id: 'x',
      language: 'en',
      source: { kind: 'text', text: NOTES },
      llm,
      signal: controller.signal,
      onEvent: (e) => {
        if (e.type === 'phase' && e.phase === 'facts' && e.state === 'active') controller.abort();
      },
    });
    await expect(run).rejects.toMatchObject({ code: 'cancelled' });
    expect(existsSync(dir)).toBe(false);
    expect(llm.calls.length).toBeLessThanOrEqual(2);
  });

  it('explains AI failures in words a person can act on', async () => {
    const error = new Error('No Gemini model could answer (a, b): 400 API key not valid.');
    const run = makePack({
      dir: tempDir(),
      id: 'x',
      language: 'en',
      source: { kind: 'text', text: NOTES },
      llm: new FakeLlm({ failOn: { system: FACTS_SYSTEM, error } }),
    });
    await expect(run).rejects.toMatchObject({ code: 'bad-key' });
  });

  it('keeps the headings when the AI cannot name the lessons', async () => {
    const dir = tempDir();
    await makePack({
      dir,
      id: 'x',
      language: 'en',
      title: 'Water',
      source: { kind: 'text', text: NOTES },
      llm: new FakeLlm({ failOn: { system: PLAN_SYSTEM, error: new Error('503 overloaded') } }),
    });
    const manifest = await new Pack(dir).manifest();
    expect(manifest.title).toBe('Water');
    expect(manifest.units[0]?.lessons[0]?.title).toBe('Water on Earth');
  });

  it('reads a PDF with the AI, a few pages per lesson', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 4; i++) doc.addPage([200, 200]);
    const file = join(mkdtempSync(join(tmpdir(), 'gl-pdf-')), 'book.pdf');
    writeFileSync(file, await doc.save());
    const dir = tempDir();
    const summary = await makePack({
      dir,
      id: 'book',
      language: 'en',
      source: { kind: 'pdf', file },
      llm: new FakeLlm(),
    });
    const manifest = await new Pack(dir).manifest();
    expect(manifest.source.file).toBe('source.pdf');
    expect(manifest.units[0]?.lessons.map((l) => l.pages)).toEqual([
      [1, 3],
      [4, 4],
    ]);
    expect(summary.lessons).toBe(2);
  });

  it('refuses a file that is not a PDF', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'gl-pdf-')), 'broken.pdf');
    writeFileSync(file, 'not a pdf');
    const run = makePack({
      dir: tempDir(),
      id: 'x',
      language: 'en',
      source: { kind: 'pdf', file },
      llm: new FakeLlm(),
    });
    await expect(run).rejects.toMatchObject({ code: 'bad-file' });
  });
});

describe('groupPages', () => {
  const page = (n: number, words: number) => ({
    page: n,
    text: Array.from({ length: words }, () => 'word').join(' '),
    figures: [],
  });
  it('puts short sections together and starts a new lesson when one is full', () => {
    expect(groupPages([page(1, 50), page(2, 50), page(3, 50), page(4, 50)])).toEqual([
      [1, 2, 3],
      [4],
    ]);
    expect(groupPages([page(1, 400), page(2, 400), page(3, 100)])).toEqual([[1], [2, 3]]);
  });
});

describe('toMakePackError', () => {
  it.each([
    ['400 API key not valid. Please pass a valid API key.', 'bad-key'],
    ['TypeError: fetch failed', 'network'],
    ['429 Quota exceeded for metric GenerateRequestsPerDay', 'quota'],
    ['No Gemini model could answer (a): 503 The model is overloaded', 'busy'],
    ['something else', 'failed'],
  ])('%s → %s', (message, code) => {
    expect(toMakePackError(new Error(message)).code).toBe(code);
  });
  it('keeps a MakePackError as it is', () => {
    const error = new MakePackError('too-long');
    expect(toMakePackError(error)).toBe(error);
  });
});
