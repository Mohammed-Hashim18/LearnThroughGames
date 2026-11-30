import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readTranslation, translatedId, translationParts, translationPrompt } from './translate.ts';
import { readPackContent, writeTranslatedPack } from './translate-files.ts';

const examples = resolve(import.meta.dirname, '../../../content/examples');
const animals = await readPackContent(join(examples, 'arabic-animals'));

/** A fake AI chat: "translates" every text value by tagging it, keeps keys and ids. */
function fakeTranslate(value: unknown): unknown {
  if (typeof value === 'string') return `EN ${value}`;
  if (Array.isArray(value)) return value.map(fakeTranslate);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fakeTranslate(v)]));
  }
  return value;
}
const answerFor = (input: unknown) =>
  `Here is the translation:\n\`\`\`json\n${JSON.stringify(fakeTranslate(input))}\n\`\`\`\nHope it helps!`;

describe('translationParts', () => {
  it('puts the titles, facts and lessons in part 1 and every question in exactly one part', () => {
    const parts = translationParts(animals, 400);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]?.input).toHaveProperty('facts');
    expect(parts[0]?.input).toHaveProperty('lessons');
    expect(parts[1]?.input).not.toHaveProperty('facts');
    const ids = parts.flatMap((p) => Object.keys(p.input.questions as object));
    expect(ids.sort()).toEqual(animals.questions.map((q) => q.id).sort());
  });

  it('never sends what decides the right answer', () => {
    const json = JSON.stringify(translationParts(animals).map((p) => p.input));
    expect(json).not.toContain('answerIndex');
    expect(json).not.toContain('factIds');
  });

  it('writes a prompt naming both languages and the part', () => {
    const parts = translationParts(animals, 400);
    const second = parts[1];
    if (!second) throw new Error('expected 2 parts');
    const prompt = translationPrompt(second, 'ar', 'en');
    expect(prompt).toContain('from Arabic (Modern Standard Arabic) into English');
    expect(prompt).toContain(`part 2 of ${parts.length}`);
  });
});

describe('readTranslation', () => {
  const parts = translationParts(animals, 400);
  const answers = parts.map((p) => answerFor(p.input));

  it('reads all parts into a new English pack that keeps every id and right answer', () => {
    const read = readTranslation(answers, animals, 'en');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const { pack, skipped } = read;
    expect(skipped).toEqual([]);
    expect(pack.manifest.id).toBe(translatedId(animals.manifest.id, 'en'));
    expect(pack.manifest.language).toBe('en');
    expect(pack.manifest.title).toBe(`EN ${animals.manifest.title}`);
    expect(pack.manifest.source.file).toBeUndefined();
    expect(pack.facts.map((f) => f.id)).toEqual(animals.facts.map((f) => f.id));
    expect(pack.facts.every((f) => f.statement.startsWith('EN '))).toBe(true);
    expect(pack.questions).toHaveLength(animals.questions.length);
    for (const [i, q] of pack.questions.entries()) {
      const original = animals.questions[i];
      if (!original) throw new Error(`no question ${i}`);
      expect(q.id).toBe(original.id);
      expect(q.factIds).toEqual(original.factIds);
      expect(q.prompt).toBe(`EN ${original.prompt}`);
      if (q.type === 'multiple-choice' && original.type === 'multiple-choice') {
        expect(q.answerIndex).toBe(original.answerIndex);
      }
      if (q.type === 'true-false' && original.type === 'true-false') {
        expect(q.answer).toBe(original.answer);
      }
    }
    expect(pack.lessons[0]?.sections.length).toBe(animals.lessons[0]?.sections.length);
    expect(pack.lessons[0]?.sections[0]?.factIds).toEqual(animals.lessons[0]?.sections[0]?.factIds);
  });

  it('leaves out a question whose choices changed, and keeps the rest', () => {
    const mc = animals.questions.find((q) => q.type === 'multiple-choice');
    expect(mc).toBeDefined();
    const broken = parts.map((p) => {
      const out = fakeTranslate(p.input) as { questions: Record<string, { choices?: string[] }> };
      const q = mc ? out.questions[mc.id] : undefined;
      if (q?.choices) q.choices = q.choices.slice(0, 2);
      return JSON.stringify(out);
    });
    const read = readTranslation(broken, animals, 'en');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.skipped).toEqual([`${mc?.id}: choices changed`]);
    expect(read.pack.questions).toHaveLength(animals.questions.length - 1);
  });

  it('refuses an answer with a missing fact (no half-translated packs)', () => {
    const first = fakeTranslate(parts[0]?.input) as { facts: Record<string, string> };
    const [factId] = Object.keys(first.facts);
    if (factId) delete first.facts[factId];
    const read = readTranslation([JSON.stringify(first), ...answers.slice(1)], animals, 'en');
    expect(read).toEqual({ ok: false, problem: 'missing', detail: `facts ${factId}` });
  });

  it('says which part is empty or not JSON', () => {
    const first = answers[0] ?? '';
    expect(readTranslation(['', ''], animals, 'en')).toMatchObject({ problem: 'empty' });
    expect(readTranslation([first, ''], animals, 'en')).toMatchObject({
      problem: 'missing',
      detail: 'part 2',
    });
    expect(readTranslation([first, 'sorry, I cannot'], animals, 'en')).toMatchObject({
      problem: 'no-json',
      detail: 'part 2',
    });
  });

  it('swaps the language part of the id, or adds one', () => {
    expect(translatedId('example-ar-amazing-animals', 'en')).toBe('example-en-amazing-animals');
    expect(translatedId('animals-ar', 'en')).toBe('animals-en');
    expect(translatedId('animals', 'en')).toBe('animals-en');
  });
});

describe('writeTranslatedPack', () => {
  it('writes a pack that reads back the same', async () => {
    const read = readTranslation(
      translationParts(animals).map((p) => answerFor(p.input)),
      animals,
      'en',
    );
    if (!read.ok) throw new Error(read.problem);
    const dir = await mkdtemp(join(tmpdir(), 'gl-translate-'));
    try {
      const out = join(dir, 'pack');
      await writeTranslatedPack(out, read.pack);
      const back = await readPackContent(out);
      expect(back.manifest.id).toBe(read.pack.manifest.id);
      expect(back.questions).toEqual(read.pack.questions);
      expect(back.lessons).toEqual(read.pack.lessons);
      await expect(writeTranslatedPack(out, read.pack)).rejects.toThrow('not empty');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
