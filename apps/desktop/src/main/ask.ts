import { Pack } from '@game-learning/content/fs';
import { type AskIndex, askNotes, askOwnAiPrompt, buildAskIndex } from '@game-learning/core';
import { type AskReply, MAX_QUESTION_CHARS } from '../shared/ask-bridge.ts';

/**
 * "Ask the companion" in the app: reads the pack being studied once, keeps its search index,
 * and answers questions offline (see packages/core/src/ask.ts). No Electron here, so it is
 * unit-tested.
 */
export function createAsk(deps: {
  packDir: () => string;
  language: () => string;
  ownAi: () => boolean;
  log: (message: string) => void;
}) {
  const cache = new Map<string, Promise<{ index: AskIndex; title: string }>>();

  function indexFor(dir: string) {
    let entry = cache.get(dir);
    if (!entry) {
      entry = (async () => {
        const pack = new Pack(dir);
        const manifest = await pack.manifest();
        const lessons = await pack.readLessons();
        const facts = pack.has('facts.json') ? await pack.readFacts() : [];
        const index = buildAskIndex({ lessons, facts, manifest });
        deps.log(`ask: indexed ${index.docs.length} passages of ${manifest.id}`);
        return { index, title: manifest.title };
      })();
      // A pack that failed to read can be tried again.
      entry.catch(() => cache.delete(dir));
      cache.set(dir, entry);
    }
    return entry;
  }

  const clean = (question: unknown) => String(question ?? '').slice(0, MAX_QUESTION_CHARS);

  return {
    async ask(question: unknown): Promise<AskReply> {
      const { index } = await indexFor(deps.packDir());
      const result = askNotes(index, clean(question));
      return { ...result, language: deps.language(), ownAi: deps.ownAi() };
    },
    /** The "Ask your own AI" prompt: the question and the best passages (whole section first). */
    async prompt(question: unknown): Promise<string> {
      const { index, title } = await indexFor(deps.packDir());
      const text = clean(question);
      const result = askNotes(index, text, { more: 3 });
      const passages = result.found
        ? [result.best, ...result.more].map((hit, i) => ({
            source: hit.source,
            text: i === 0 && hit.section ? hit.section.body : hit.text,
          }))
        : [];
      return askOwnAiPrompt({
        question: text,
        language: index.language,
        packTitle: title,
        passages,
      });
    },
  };
}
