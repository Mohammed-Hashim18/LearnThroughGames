import { FORMAT_VERSION, type PackManifest } from '@game-learning/content';
import { balanceAnswers } from '@game-learning/pipeline/balance';
import type { OwnAiPack } from '@game-learning/pipeline/own-ai';
import type { RawPack } from '../packs.ts';
import type { NotesLanguage } from './prompts.ts';

/**
 * "Use your own AI" in the browser: the pack read from the answer the visitor pasted (no key,
 * no AI call from this page), in the demo's in-memory format. The right answers are spread over
 * the choice positions, as the pipeline's `balance` step does.
 */
export function packFromOwnAnswer(made: OwnAiPack, lang: NotesLanguage, now = new Date()): RawPack {
  const title = made.title;
  const manifest: PackManifest = {
    formatVersion: FORMAT_VERSION,
    id: `my-notes-${now.getTime().toString(36)}`,
    title,
    language: lang,
    subject: title,
    audience: {},
    source: { title: lang === 'ar' ? 'ملاحظاتي' : 'My notes', pageOffset: 0 },
    units: [
      {
        id: 'u1',
        title,
        lessons: made.lessons.map((l) => ({ id: l.id, title: l.title, pages: [1, 1] })),
      },
    ],
  };
  return {
    manifest,
    facts: made.facts.map((f) => ({ ...f, pages: [1] })),
    lessons: made.lessons,
    questions: balanceAnswers(made.questions).questions,
  };
}
