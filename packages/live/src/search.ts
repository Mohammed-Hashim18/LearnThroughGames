import { wakeWords } from './wake.ts';

/** A piece of the pack the companion can look up: a lesson section, a fact, a key word. */
export interface Snippet {
  /** Where it comes from, e.g. "The water cycle · Remember". */
  source: string;
  text: string;
}

/** Words too common to help find anything (English and Arabic). */
const COMMON = new Set(
  'the a an and or of to in on at is are was were be it its this that what which who how why when where do does did my your about from with for as by can tell me us you we they he she them there here notes note say says please من في على عن الى إلى ما ماذا هل هو هي هذا هذه ذلك التي الذي كيف لماذا متى اين أين كم مع او أو ثم قد لا نعم يا انا أنا انت أنت'
    .split(' ')
    .flatMap((w) => wakeWords(w)),
);

const terms = (text: string) => wakeWords(text).filter((w) => w.length >= 2 && !COMMON.has(w));

/** The same word in another form: a long enough shared start ("evaporates" ↔ "evaporation"). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4) return false;
  let shared = 0;
  while (shared < shorter && a[shared] === b[shared]) shared++;
  return shared >= Math.max(4, shorter - 3);
}

/**
 * The snippets that best match the question, by shared words (rarer words count more; a word
 * also matches longer forms of it, "rain" ↔ "raindrops", "المطر" ↔ "مطر" with the article off).
 */
export function searchSnippets(snippets: readonly Snippet[], query: string, limit = 3): Snippet[] {
  const strip = (w: string) => (w.startsWith('ال') && w.length > 4 ? w.slice(2) : w);
  const wanted = [...new Set(terms(query).map(strip))];
  if (wanted.length === 0) return [];
  const docs = snippets.map((s) => terms(`${s.source} ${s.text}`).map(strip));
  const matches = (doc: string[], w: string) => doc.some((d) => sameWord(d, w));
  const weight = new Map(
    wanted.map((w) => {
      const n = docs.filter((doc) => matches(doc, w)).length;
      return [w, n === 0 ? 0 : Math.log(1 + snippets.length / n)];
    }),
  );
  return snippets
    .map((snippet, i) => ({
      snippet,
      score: wanted.reduce(
        (sum, w) => sum + (matches(docs[i] ?? [], w) ? (weight.get(w) ?? 0) : 0),
        0,
      ),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.snippet);
}

/** The parts of a pack's lessons and facts that look_up searches. */
export interface SnippetSource {
  lessons: {
    title: string;
    sections: { title?: string | undefined; body: string }[];
    keyWords?: { term: string; meaning: string }[];
  }[];
  facts: { statement: string }[];
}

/** Lesson sections, key words and facts as search snippets. */
export function packSnippetsOf(pack: SnippetSource): Snippet[] {
  const snippets: Snippet[] = [];
  for (const lesson of pack.lessons) {
    for (const section of lesson.sections) {
      snippets.push({
        source: section.title ? `${lesson.title} · ${section.title}` : lesson.title,
        text: section.body,
      });
    }
    for (const word of lesson.keyWords ?? []) {
      snippets.push({ source: lesson.title, text: `${word.term}: ${word.meaning}` });
    }
  }
  for (const fact of pack.facts) snippets.push({ source: 'Fact', text: fact.statement });
  return snippets;
}
