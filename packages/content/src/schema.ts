import { z } from 'zod';

/**
 * Content pack format, version 1.
 * A pack is a folder of plain files that people can read, review, translate and share:
 *
 *   pack.json             manifest (this file's PackManifest)
 *   source/pNNN.json      the original pages, transcribed (SourcePage)
 *   facts.json            every piece of knowledge in the source, with page refs (Fact[])
 *   lessons/<id>.json     the reworked lessons (Lesson)
 *   lessons/<id>.md       the same lesson rendered for reading
 *   coverage.json         check that every fact is taught and nothing was invented (CoverageReport)
 *   questions.json        challenges built from the facts (Question[])
 */
export const FORMAT_VERSION = 1;

const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'lowercase id: letters, digits, dashes');

export const SourceLesson = z.object({
  id,
  title: z.string(),
  /** Inclusive printed page range in the source book. */
  pages: z.tuple([z.number().int(), z.number().int()]),
});

export const SourceUnit = z.object({
  id,
  title: z.string(),
  lessons: z.array(SourceLesson),
  /** Unit review/exercises pages, if any. */
  reviewPages: z.tuple([z.number().int(), z.number().int()]).optional(),
});

export const PackManifest = z.object({
  formatVersion: z.literal(FORMAT_VERSION),
  id,
  title: z.string(),
  /** BCP 47 language tag of the pack's content, e.g. "ar" or "en". */
  language: z.string(),
  subject: z.string(),
  audience: z.object({ grade: z.number().int().optional(), ageRange: z.string().optional() }),
  source: z.object({
    title: z.string(),
    publisher: z.string().optional(),
    /**
     * Path to the source: a PDF book, or notes as Markdown / text (.md, .txt; each `## ` section
     * is one page). Relative to the pack folder or absolute. Copyrighted books are never committed.
     */
    file: z.string().optional(),
    /** PDF page number = printed page number + pageOffset (PDF only). */
    pageOffset: z.number().int().default(0),
  }),
  license: z.string().optional(),
  units: z.array(SourceUnit),
  /**
   * "Checked by a teacher": written when a reviewed copy is exported (see review.ts). Holds
   * a short fingerprint of every question the teacher checked, so questions added later show
   * as not reviewed.
   */
  review: z
    .object({
      reviewer: z.string().max(80),
      /** ISO date of the review. */
      date: z.string(),
      fingerprints: z.array(z.string()),
    })
    .optional(),
});
export type PackManifest = z.infer<typeof PackManifest>;

export const SourcePage = z.object({
  page: z.number().int().describe('Printed page number'),
  text: z.string().describe('All text on the page as Markdown, in reading order'),
  figures: z
    .array(
      z.object({
        description: z.string().describe('What the picture shows and what it teaches'),
        caption: z.string().optional(),
      }),
    )
    .describe('Pictures, diagrams and tables that carry information'),
});
export type SourcePage = z.infer<typeof SourcePage>;

export const FactKind = z.enum([
  'definition',
  'fact',
  'process',
  'function',
  'classification',
  'example',
  'comparison',
  'health-advice',
  'vocabulary',
]);

export const Fact = z.object({
  id: z.string().describe('Stable id, e.g. "u1-l2-f03"'),
  unitId: z.string(),
  lessonId: z.string(),
  statement: z.string().describe('One self-contained piece of knowledge, in the pack language'),
  kind: FactKind,
  pages: z.array(z.number().int()),
  importance: z.enum(['core', 'supporting']),
});
export type Fact = z.infer<typeof Fact>;

export const SectionKind = z.enum([
  'hook',
  'explain',
  'example',
  'picture-this',
  'remember',
  'did-you-know',
  'try-it',
  'summary',
]);

export const Lesson = z.object({
  id: z.string(),
  unitId: z.string(),
  sourceLessonId: z.string(),
  title: z.string(),
  sections: z.array(
    z.object({
      kind: SectionKind,
      title: z.string().optional(),
      body: z.string().describe('Markdown'),
      factIds: z.array(z.string()).describe('Facts this section teaches'),
    }),
  ),
  keyWords: z.array(z.object({ term: z.string(), meaning: z.string() })),
});
export type Lesson = z.infer<typeof Lesson>;

export const FaithfulnessIssue = z.object({
  lessonId: z.string(),
  quote: z.string().describe('The exact text in the lesson'),
  problem: z.string(),
  kind: z.enum(['contradicts-source', 'not-in-source', 'oversimplified-wrong', 'unclear']),
  severity: z.enum(['high', 'low']),
});

export const QuestionIssue = z.object({
  questionId: z.string(),
  problem: z.string(),
  kind: z.enum(['wrong-answer', 'several-right', 'not-answerable', 'confusing']),
  severity: z.enum(['high', 'low']),
});
export type QuestionIssue = z.infer<typeof QuestionIssue>;

export const CoverageReport = z.object({
  totalFacts: z.number().int(),
  coveredFacts: z.number().int(),
  missingFactIds: z.array(z.string()),
  unknownFactIds: z.array(z.string()),
  issues: z.array(FaithfulnessIssue),
  /** Problems found in questions by the `review` step (missing in older packs). */
  questionIssues: z.array(QuestionIssue).default([]),
});
export type CoverageReport = z.infer<typeof CoverageReport>;

const unique = (items: string[]) => new Set(items).size === items.length;

const QuestionBase = z.object({
  id: z.string(),
  factIds: z.array(z.string()).min(1),
  prompt: z.string(),
  explanation: z.string().describe('Short, kind explanation shown after answering'),
  difficulty: z.number().int().min(1).max(3),
  /**
   * Optional memory tip shown after a wrong answer: a short mnemonic, vivid comparison or little
   * trick (about 25 words at most) that helps remember the right answer next time.
   */
  tip: z.string().min(1).max(300).optional(),
  /**
   * Optional "Why?" follow-up after a right answer: the real reason and 2 believable wrong ones.
   * Without it, the app builds one from explanations when it safely can.
   */
  why: z
    .object({
      /** The question to ask; default "… Why?". */
      prompt: z.string().min(1).optional(),
      reason: z.string().min(1),
      wrong: z.array(z.string().min(1)).min(2).max(3),
    })
    .optional(),
});

export const Question = z.discriminatedUnion('type', [
  QuestionBase.extend({
    type: z.literal('multiple-choice'),
    choices: z.array(z.string()).min(3).max(4),
    answerIndex: z.number().int().min(0),
  }),
  QuestionBase.extend({ type: z.literal('true-false'), answer: z.boolean() }),
  /** The player writes the answer. Small typos and spelling variants are accepted. */
  QuestionBase.extend({
    type: z.literal('typed'),
    /** Accepted answers; the first one is shown as "the answer". */
    answers: z.array(z.string().min(1)).min(1),
  }),
  /** Put the items in order (steps of a process, stages of growth…). Shown shuffled. */
  QuestionBase.extend({
    type: z.literal('ordering'),
    /** The items in the right order. */
    items: z.array(z.string().min(1)).min(3).max(6).refine(unique, 'items must be different'),
  }),
  /** Match each term on the left with its partner on the right (shown shuffled). */
  QuestionBase.extend({
    type: z.literal('matching'),
    pairs: z
      .array(z.object({ left: z.string().min(1), right: z.string().min(1) }))
      .min(3)
      .max(5)
      .refine(
        (pairs) => unique(pairs.map((p) => p.left)) && unique(pairs.map((p) => p.right)),
        'left and right items must be different',
      ),
  }),
]);
export type Question = z.infer<typeof Question>;
