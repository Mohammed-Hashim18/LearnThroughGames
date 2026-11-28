import { type Fact, type Lesson, type PackManifest, Question } from '@game-learning/content';
import { z } from 'zod';
import { extractJson } from './own-ai.ts';

/**
 * Translate a pack with your own AI (no key): Arabic ↔ English. The app sends only the words to
 * translate, keyed by id, so everything else (which answer is right, which fact a question tests,
 * the order of items) stays exactly as in the original. The answer is checked against the original
 * before anything is written: every fact and lesson must come back, a question must keep its
 * number of choices, items and pairs. A question that comes back broken is left out (and listed).
 *
 * Long packs are split into parts (one prompt each), so each fits in a chat answer.
 * No file system code here; writing the new pack is `writeTranslatedPack` in translate-files.ts.
 */

export type PackLanguage = 'ar' | 'en';

export interface PackContent {
  manifest: PackManifest;
  facts: Fact[];
  lessons: Lesson[];
  questions: Question[];
}

/** About this many words per prompt part (a chat answer of ~2–3 pages). */
export const TRANSLATE_PART_WORDS = 1800;

const LANGUAGE_NAME: Record<PackLanguage, string> = {
  ar: 'Arabic (Modern Standard Arabic)',
  en: 'English',
};

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const countWords = (value: unknown): number =>
  typeof value === 'string'
    ? words(value)
    : Array.isArray(value)
      ? value.reduce((n: number, v) => n + countWords(v), 0)
      : value && typeof value === 'object'
        ? Object.values(value).reduce((n: number, v) => n + countWords(v), 0)
        : 0;

/** The words of one question to translate (nothing that decides the right answer). */
export function questionText(q: Question): Record<string, unknown> {
  const base = { prompt: q.prompt, explanation: q.explanation };
  switch (q.type) {
    case 'multiple-choice':
      return { ...base, choices: q.choices };
    case 'typed':
      return { ...base, answers: q.answers };
    case 'ordering':
      return { ...base, items: q.items };
    case 'matching':
      return { ...base, pairs: q.pairs };
    default:
      return base;
  }
}

function lessonText(l: Lesson) {
  return {
    title: l.title,
    sections: l.sections.map((s) =>
      s.title ? { title: s.title, body: s.body } : { body: s.body },
    ),
    keyWords: l.keyWords,
  };
}

/** What a part asks the AI to translate. Part 1 also holds the titles, facts and lessons. */
export interface TranslationPart {
  index: number;
  total: number;
  /** The JSON to translate, already shaped like the answer. */
  input: Record<string, unknown>;
}

/** Splits a pack into parts of about `partWords` words each. */
export function translationParts(
  pack: PackContent,
  partWords = TRANSLATE_PART_WORDS,
): TranslationPart[] {
  const head: Record<string, unknown> = {
    title: pack.manifest.title,
    units: Object.fromEntries(
      pack.manifest.units.map((u) => [
        u.id,
        { title: u.title, lessons: Object.fromEntries(u.lessons.map((l) => [l.id, l.title])) },
      ]),
    ),
    facts: Object.fromEntries(pack.facts.map((f) => [f.id, f.statement])),
    lessons: Object.fromEntries(pack.lessons.map((l) => [l.id, lessonText(l)])),
  };
  const parts: Record<string, unknown>[] = [];
  let current: Record<string, unknown> = { ...head, questions: {} };
  let size = countWords(head);
  for (const q of pack.questions) {
    const text = questionText(q);
    const n = countWords(text);
    if (size + n > partWords && Object.keys(current.questions as object).length > 0) {
      parts.push(current);
      current = { questions: {} };
      size = 0;
    }
    (current.questions as Record<string, unknown>)[q.id] = text;
    size += n;
  }
  parts.push(current);
  return parts.map((input, i) => ({ index: i + 1, total: parts.length, input }));
}

/** The prompt for one part, to paste into any AI chat. */
export function translationPrompt(
  part: TranslationPart,
  from: PackLanguage,
  to: PackLanguage,
): string {
  const partLine =
    part.total > 1
      ? `This is part ${part.index} of ${part.total} of the pack. Translate only this part.\n`
      : '';
  return `Translate this study pack for a learning game from ${LANGUAGE_NAME[from]} into ${LANGUAGE_NAME[to]}.
${partLine}
Rules:
- Translate every text value. Keep every key and every id exactly as it is (ids look like "u1-l1-f01").
- Keep lists the same length and in the same order: the same number of choices, items, pairs and sections. The right answer is decided by position, so never reorder.
- For "answers" (typed answers), give the main translation first, then common spelling variants in ${LANGUAGE_NAME[to]}.
- Keep the meaning exact and the sentences short, clear and kind, for a school student. Do not add or remove facts.
- Names of people and places: use the usual ${LANGUAGE_NAME[to]} form.

Answer with ONLY the translated JSON, in exactly the same shape, nothing before or after it.

${JSON.stringify(part.input, null, 2)}`;
}

// ── Reading the answers ────────────────────────────────────────────────────────

export type TranslateProblem = 'empty' | 'no-json' | 'bad-json' | 'missing' | 'wrong-shape';

export type TranslateRead =
  | { ok: true; pack: PackContent; skipped: string[] }
  | { ok: false; problem: TranslateProblem; detail: string };

const text = z.string().trim().min(1);
const LessonAnswer = z.object({
  title: text,
  sections: z.array(z.object({ title: z.string().optional(), body: text })),
  keyWords: z.array(z.object({ term: text, meaning: text })).default([]),
});
const AnswerShape = z.object({
  title: z.string().optional(),
  units: z
    .record(
      z.string(),
      z.object({
        title: z.string().optional(),
        lessons: z.record(z.string(), z.string()).optional(),
      }),
    )
    .optional(),
  facts: z.record(z.string(), z.string()).optional(),
  lessons: z.record(z.string(), z.unknown()).optional(),
  questions: z.record(z.string(), z.unknown()).optional(),
});

const sameLength = (a: unknown, b: unknown[] | undefined) =>
  Array.isArray(a) && b !== undefined && a.length === b.length;
const strings = (a: unknown): a is string[] =>
  Array.isArray(a) && a.every((s) => typeof s === 'string' && s.trim().length > 0);

/** One question with its translated words, or why it cannot be used. */
function translateQuestion(q: Question, raw: unknown): Question | string {
  if (!raw || typeof raw !== 'object') return 'missing';
  const t = raw as Record<string, unknown>;
  if (typeof t.prompt !== 'string' || !t.prompt.trim()) return 'no prompt';
  const explanation = typeof t.explanation === 'string' ? t.explanation.trim() : '';
  const base = { ...q, prompt: t.prompt.trim(), explanation };
  let candidate: unknown;
  switch (q.type) {
    case 'multiple-choice':
      if (!strings(t.choices) || !sameLength(t.choices, q.choices)) return 'choices changed';
      candidate = { ...base, choices: t.choices.map((c) => c.trim()) };
      break;
    case 'typed':
      if (!strings(t.answers) || t.answers.length === 0) return 'no answer';
      candidate = { ...base, answers: t.answers.map((a) => a.trim()) };
      break;
    case 'ordering':
      if (!strings(t.items) || !sameLength(t.items, q.items)) return 'items changed';
      candidate = { ...base, items: t.items.map((i) => i.trim()) };
      break;
    case 'matching': {
      const pairs = t.pairs;
      if (
        !Array.isArray(pairs) ||
        pairs.length !== q.pairs.length ||
        !pairs.every(
          (p) =>
            p && typeof p.left === 'string' && typeof p.right === 'string' && p.left && p.right,
        )
      )
        return 'pairs changed';
      candidate = {
        ...base,
        pairs: pairs.map((p: { left: string; right: string }) => ({
          left: p.left.trim(),
          right: p.right.trim(),
        })),
      };
      break;
    }
    default:
      candidate = base;
  }
  const valid = Question.safeParse(candidate);
  return valid.success ? valid.data : (valid.error.issues[0]?.message ?? 'invalid');
}

/** Reads the pasted answers (one per part) into the translated pack, or says what is wrong. */
export function readTranslation(
  answers: string[],
  original: PackContent,
  to: PackLanguage,
): TranslateRead {
  if (answers.every((a) => !a.trim())) return { ok: false, problem: 'empty', detail: '' };
  const merged: z.infer<typeof AnswerShape> = { units: {}, facts: {}, lessons: {}, questions: {} };
  for (const [i, answer] of answers.entries()) {
    if (!answer.trim()) return { ok: false, problem: 'missing', detail: `part ${i + 1}` };
    let raw: unknown;
    try {
      raw = extractJson(answer);
    } catch (error) {
      const noJson = error instanceof SyntaxError && error.message === 'no-json';
      return {
        ok: false,
        problem: noJson ? 'no-json' : 'bad-json',
        detail: `part ${i + 1}${noJson ? '' : `: ${String((error as Error).message).slice(0, 120)}`}`,
      };
    }
    const parsed = AnswerShape.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        ok: false,
        problem: 'wrong-shape',
        detail: `part ${i + 1}: ${issue ? `${issue.path.join('.')} ${issue.message}` : ''}`.trim(),
      };
    }
    const p = parsed.data;
    if (p.title?.trim()) merged.title = p.title.trim();
    Object.assign(merged.units ?? {}, p.units);
    Object.assign(merged.facts ?? {}, p.facts);
    Object.assign(merged.lessons ?? {}, p.lessons);
    Object.assign(merged.questions ?? {}, p.questions);
  }

  // Facts and lessons must all come back: a pack half in one language is worse than none.
  const missingFacts = original.facts.filter((f) => !merged.facts?.[f.id]?.trim());
  if (missingFacts.length) {
    return {
      ok: false,
      problem: 'missing',
      detail: `facts ${missingFacts.map((f) => f.id).join(', ')}`,
    };
  }
  const lessons: Lesson[] = [];
  for (const lesson of original.lessons) {
    const parsed = LessonAnswer.safeParse(merged.lessons?.[lesson.id]);
    if (!parsed.success || parsed.data.sections.length !== lesson.sections.length) {
      return { ok: false, problem: 'missing', detail: `lesson ${lesson.id}` };
    }
    const t = parsed.data;
    lessons.push({
      ...lesson,
      title: t.title,
      sections: lesson.sections.map((s, i) => {
        const ts = t.sections[i];
        const title = ts?.title?.trim();
        return { ...s, body: ts?.body ?? s.body, ...(s.title && title ? { title } : {}) };
      }),
      keyWords: t.keyWords,
    });
  }
  const facts = original.facts.map((f) => ({
    ...f,
    statement: (merged.facts?.[f.id] ?? '').trim(),
  }));

  const skipped: string[] = [];
  const questions: Question[] = [];
  for (const q of original.questions) {
    const result = translateQuestion(q, merged.questions?.[q.id]);
    if (typeof result === 'string') skipped.push(`${q.id}: ${result}`);
    else questions.push(result);
  }
  if (questions.length === 0) {
    return { ok: false, problem: 'missing', detail: 'questions' };
  }

  const manifest: PackManifest = {
    ...original.manifest,
    id: translatedId(original.manifest.id, to),
    title: merged.title || original.manifest.title,
    language: to,
    source: {
      title: `Translated from "${original.manifest.title}" (${original.manifest.language})`,
      pageOffset: 0,
    },
    units: original.manifest.units.map((u) => {
      const tu = merged.units?.[u.id];
      return {
        ...u,
        title: tu?.title?.trim() || u.title,
        lessons: u.lessons.map((l) => ({ ...l, title: tu?.lessons?.[l.id]?.trim() || l.title })),
      };
    }),
  };
  return { ok: true, pack: { manifest, facts, lessons, questions }, skipped };
}

/**
 * The new pack's id: the original's with the language part swapped ("example-ar-animals" →
 * "example-en-animals"), or with the target language added when the id names no language.
 */
export function translatedId(id: string, to: PackLanguage): string {
  const parts = id.split('-');
  const at = parts.findIndex((p) => p === 'ar' || p === 'en');
  if (at < 0) return `${id}-${to}`;
  parts[at] = to;
  return parts.join('-');
}

/** The other language: what most people want. */
export function otherLanguage(language: string): PackLanguage {
  return language.startsWith('ar') ? 'en' : 'ar';
}
