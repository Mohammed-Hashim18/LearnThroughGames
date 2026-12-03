import {
  Fact,
  FactKind,
  FORMAT_VERSION,
  Lesson,
  type PackManifest,
  type Question,
  QuestionIssue,
  SectionKind,
} from '@game-learning/content';
import { balanceAnswers } from '@game-learning/pipeline/balance';
import { DraftQuestion, toQuestion } from '@game-learning/pipeline/draft-question';
import { z } from 'zod';
import type { RawPack } from '../packs.ts';
import { generateJson, OwnPackError } from './gemini.ts';
import {
  FACTS_AND_LESSON_SYSTEM,
  factsAndLessonPrompt,
  NOTES_QUESTIONS_SYSTEM,
  NOTES_REVIEW_SYSTEM,
  type NotesLanguage,
  questionsPrompt,
  reviewPrompt,
} from './prompts.ts';

/**
 * "Make your own pack": the visitor's notes become facts, one short lesson and questions, in the
 * browser, in three calls to Gemini (facts + lesson, questions, review). Every item is checked
 * with the content package's schemas; bad items are dropped, not fixed.
 */

export const MAX_NOTES = 3000;
export const MIN_NOTES = 40;
/** Fewer good questions than this is not worth playing: the visitor is asked to try again. */
export const MIN_QUESTIONS = 4;

export type StepId = 'read' | 'facts' | 'lesson' | 'questions' | 'review';
export const STEPS: StepId[] = ['read', 'facts', 'lesson', 'questions', 'review'];

export interface Progress {
  step: StepId;
  state: 'active' | 'done';
  /** What the step produced: words read, facts, lesson parts, questions written, kept. */
  count?: number;
}

export interface GenerateOptions {
  notes: string;
  lang: NotesLanguage;
  apiKey: string;
  /** Judge access: made through our Worker with the project's key (see judge.ts). */
  judge?: string;
  proxy?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  models?: string[];
  onProgress?: (progress: Progress) => void;
  now?: () => Date;
  /** For tests: wait without real time passing. */
  wait?: (ms: number) => Promise<void>;
}

export interface GenerateStats {
  ms: number;
  /** The model that answered each call. */
  models: string[];
  facts: number;
  lessonSections: number;
  /** Questions the AI wrote, how many failed the schema, how many the review flagged. */
  written: number;
  invalid: number;
  flagged: number;
  kept: number;
  types: Partial<Record<Question['type'], number>>;
  /** False when the review call failed and the questions were kept unchecked. */
  reviewed: boolean;
}

export interface GenerateResult {
  pack: RawPack;
  stats: GenerateStats;
}

// What the model is asked for (its response schema). Gemini handles flat shapes best.
const DraftFact = z.object({
  statement: z.string(),
  kind: FactKind,
  importance: z.enum(['core', 'supporting']),
});
const DraftSection = z.object({
  kind: SectionKind,
  title: z.string(),
  body: z.string().describe('Markdown'),
  factNumbers: z.array(z.number().int()).describe('Numbers (1, 2, 3…) of the facts it teaches'),
});
export const FactsAndLessonDraft = z.object({
  title: z.string().describe('A short title for the pack, 2-5 words'),
  subject: z.string(),
  facts: z.array(DraftFact),
  lesson: z.object({
    title: z.string(),
    sections: z.array(DraftSection),
    keyWords: z.array(z.object({ term: z.string(), meaning: z.string() })),
  }),
});
const QuestionsDraft = z.object({ questions: z.array(DraftQuestion) });
const ReviewDraft = z.object({ issues: z.array(QuestionIssue) });

// How answers are checked: the envelope only, so one bad item does not throw the rest away.
const looseList = (key: string) => z.object({ [key]: z.array(z.unknown()) });
const FactsAndLessonAccept = z.object({
  title: z.string(),
  subject: z.string().catch(''),
  facts: z.array(z.unknown()),
  lesson: z.object({
    title: z.string(),
    sections: z.array(z.unknown()),
    keyWords: z.array(z.unknown()).catch([]),
  }),
});

const UNIT = 'u1';
const LESSON = 'l1';

export async function generateOwnPack(options: GenerateOptions): Promise<GenerateResult> {
  const started = Date.now();
  const report = options.onProgress ?? (() => {});
  const notes = options.notes.trim().slice(0, MAX_NOTES);
  const { lang } = options;
  if (!options.apiKey.trim() && !options.judge) throw new OwnPackError('no-key');
  if (notes.length < MIN_NOTES) throw new OwnPackError('too-short');
  const client = {
    apiKey: options.apiKey,
    ...(options.judge ? { judge: options.judge, proxy: options.proxy ?? '' } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.models ? { models: options.models } : {}),
    ...(options.wait ? { wait: options.wait } : {}),
    // Shared by the three calls: a model that hung or is out of daily quota is tried once.
    skip: new Set<string>(),
  };
  const models: string[] = [];

  report({ step: 'read', state: 'active' });
  report({ step: 'read', state: 'done', count: notes.split(/\s+/).filter(Boolean).length });

  // Call 1: facts and a short lesson.
  report({ step: 'facts', state: 'active' });
  report({ step: 'lesson', state: 'active' });
  const first = await generateJson(client, {
    system: FACTS_AND_LESSON_SYSTEM,
    text: factsAndLessonPrompt(notes, lang),
    schema: FactsAndLessonDraft,
    accept: FactsAndLessonAccept,
    temperature: 0.2,
  });
  models.push(first.model);
  const facts = toFacts(first.value.facts);
  if (facts.length === 0) throw new OwnPackError('too-few');
  report({ step: 'facts', state: 'done', count: facts.length });
  const lesson = toLesson(first.value.lesson, facts);
  report({ step: 'lesson', state: 'done', count: lesson.sections.length });

  // Call 2: questions.
  report({ step: 'questions', state: 'active' });
  const second = await generateJson(client, {
    system: NOTES_QUESTIONS_SYSTEM,
    text: questionsPrompt(facts, lesson, lang, notes),
    schema: QuestionsDraft,
    accept: looseList('questions'),
    temperature: 0.5,
  });
  models.push(second.model);
  const drafts = second.value.questions as unknown[];
  const written = toQuestions(drafts, facts);
  report({ step: 'questions', state: 'done', count: written.length });

  // Call 3: a second look; questions flagged as wrong are dropped.
  report({ step: 'review', state: 'active' });
  let kept = written;
  let reviewed = false;
  if (written.length > 0) {
    try {
      const third = await generateJson(client, {
        system: NOTES_REVIEW_SYSTEM,
        text: reviewPrompt(facts, written),
        schema: ReviewDraft,
        accept: looseList('issues'),
        temperature: 0,
      });
      models.push(third.model);
      kept = dropFlagged(written, third.value.issues as unknown[]);
      reviewed = true;
    } catch (error) {
      // The questions passed the schemas already; an unavailable checker should not cost the
      // visitor their pack. Only a cancel stops here.
      if (error instanceof OwnPackError && error.code === 'cancelled') throw error;
    }
  }
  const questions = balanceAnswers(kept).questions;
  report({ step: 'review', state: 'done', count: questions.length });
  if (questions.length < MIN_QUESTIONS) throw new OwnPackError('too-few');

  const pack = buildPack({
    title: first.value.title,
    subject: first.value.subject,
    lang,
    facts,
    lesson,
    questions,
    now: options.now?.() ?? new Date(),
  });
  const types: GenerateStats['types'] = {};
  for (const q of questions) types[q.type] = (types[q.type] ?? 0) + 1;
  return {
    pack,
    stats: {
      ms: Date.now() - started,
      models,
      facts: facts.length,
      lessonSections: lesson.sections.length,
      written: drafts.length,
      invalid: drafts.length - written.length,
      flagged: written.length - kept.length,
      kept: questions.length,
      types,
      reviewed,
    },
  };
}

const factId = (n: number) => `n-f${String(n).padStart(2, '0')}`;

/** Valid facts only, numbered in order. */
export function toFacts(items: unknown[]): Fact[] {
  const facts: Fact[] = [];
  for (const item of items) {
    const draft = DraftFact.safeParse(item);
    if (!draft.success || !draft.data.statement.trim()) continue;
    const fact = Fact.safeParse({
      ...draft.data,
      statement: draft.data.statement.trim(),
      id: factId(facts.length + 1),
      unitId: UNIT,
      lessonId: LESSON,
      pages: [1],
    });
    if (fact.success) facts.push(fact.data);
  }
  return facts;
}

/**
 * The lesson, with fact numbers turned into fact ids. Sections that are not valid are dropped;
 * facts no section teaches get a short "remember" part, so the bench lesson covers them all.
 */
export function toLesson(
  draft: { title: string; sections: unknown[]; keyWords: unknown[] },
  facts: Fact[],
): Lesson {
  const sections: Lesson['sections'] = [];
  for (const item of draft.sections) {
    const section = DraftSection.safeParse(item);
    if (!section.success || !section.data.body.trim()) continue;
    const factIds = section.data.factNumbers
      .map((n) => facts[n - 1]?.id)
      .filter((id): id is string => id !== undefined);
    sections.push({
      kind: section.data.kind,
      ...(section.data.title.trim() ? { title: section.data.title.trim() } : {}),
      body: section.data.body.trim(),
      factIds: [...new Set(factIds)],
    });
  }
  const taught = new Set(sections.flatMap((s) => s.factIds));
  for (const fact of facts) {
    if (!taught.has(fact.id)) {
      sections.push({ kind: 'remember', body: fact.statement, factIds: [fact.id] });
    }
  }
  const keyWords = draft.keyWords.flatMap((k) => {
    const parsed = z.object({ term: z.string().min(1), meaning: z.string().min(1) }).safeParse(k);
    return parsed.success ? [parsed.data] : [];
  });
  return Lesson.parse({
    id: LESSON,
    unitId: UNIT,
    sourceLessonId: LESSON,
    title: draft.title.trim() || facts[0]?.statement.slice(0, 40) || '…',
    sections,
    keyWords,
  });
}

/** Valid questions only (the pipeline's own conversion), numbered in order. */
export function toQuestions(items: unknown[], facts: Fact[]): Question[] {
  const known = new Set(facts.map((f) => f.id));
  const questions: Question[] = [];
  for (const item of items) {
    const draft = DraftQuestion.safeParse(item);
    if (!draft.success) continue;
    const id = `n-q${String(questions.length + 1).padStart(2, '0')}`;
    const question = toQuestion(draft.data, id, known);
    if (question) questions.push(question);
  }
  return questions;
}

/** Issues that mean a question would teach something false or mark a right answer wrong. */
const SERIOUS = new Set(['wrong-answer', 'several-right', 'not-answerable']);

export function dropFlagged(questions: Question[], items: unknown[]): Question[] {
  const flagged = new Set<string>();
  for (const item of items) {
    const issue = QuestionIssue.safeParse(item);
    if (!issue.success) continue;
    if (issue.data.severity === 'high' || SERIOUS.has(issue.data.kind)) {
      flagged.add(issue.data.questionId);
    }
  }
  return questions.filter((q) => !flagged.has(q.id));
}

/** An in-memory pack in the repository's format: one unit, one lesson. */
export function buildPack(input: {
  title: string;
  subject: string;
  lang: NotesLanguage;
  facts: Fact[];
  lesson: Lesson;
  questions: Question[];
  now: Date;
}): RawPack {
  const title = input.title.trim() || input.lesson.title;
  const manifest: PackManifest = {
    formatVersion: FORMAT_VERSION,
    id: `my-notes-${input.now.getTime().toString(36)}`,
    title,
    language: input.lang,
    subject: input.subject.trim() || title,
    audience: {},
    source: { title: input.lang === 'ar' ? 'ملاحظاتي' : 'My notes', pageOffset: 0 },
    units: [
      { id: UNIT, title, lessons: [{ id: LESSON, title: input.lesson.title, pages: [1, 1] }] },
    ],
  };
  return {
    manifest,
    facts: input.facts,
    lessons: [input.lesson],
    questions: input.questions,
  };
}
