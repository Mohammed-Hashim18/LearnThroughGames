import type { Fact, Lesson, PackManifest } from '@game-learning/content';
import { plainText, termsOf, textTerms, wordsIn } from './search-text.ts';

/**
 * "Ask the companion": offline search over the pack's own lessons and facts (BM25), with a
 * snippet (the best sentence or two, matched words marked) and where it comes from. Pure: no
 * network, no files. Build the index once per pack (buildAskIndex) and reuse it.
 */

/** A piece of text with the matched words marked. */
export interface Highlight {
  text: string;
  hit?: true;
}

export interface AskSource {
  lessonId?: string;
  lessonTitle: string;
  /** The section's title (lessons have sections; packs with only facts do not). */
  sectionTitle?: string;
}

export interface AskHit {
  id: string;
  kind: 'section' | 'fact';
  source: AskSource;
  /** The best sentence window, matched words marked. */
  snippet: Highlight[];
  /** The snippet as plain text (for prompts and screen readers). */
  text: string;
  /** "Read the whole section": the section's full text (Markdown), when there is one. */
  section?: { title: string; body: string };
  score: number;
  /** Share (0..1) of the question's important words found here, weighted by rarity. */
  coverage: number;
}

export interface AskTopic {
  title: string;
  lessonTitle: string;
}

export type AskResult =
  | { found: true; question: string; best: AskHit; more: AskHit[] }
  | {
      found: false;
      question: string;
      /** The closest topics in the notes (2-3), to ask about instead. */
      closest: AskTopic[];
      /** The question had no words to search for (only "why", "the"…). */
      empty?: true;
    };

export interface AskOptions {
  /** Below this coverage the answer is "not in your notes" (default 0.5). */
  minCoverage?: number;
  /** Other passages to offer after the best one (default 2). */
  more?: number;
  /** Longest snippet in characters, about (default 320). */
  snippetChars?: number;
}

interface Doc {
  id: string;
  kind: 'section' | 'fact';
  source: AskSource;
  /** Plain text the snippet is cut from. */
  text: string;
  section?: { title: string; body: string };
  /** Section docs: the section a fact belongs to, to avoid offering the same place twice. */
  place: string;
  tf: Map<string, number>;
  length: number;
}

export interface AskIndex {
  readonly docs: Doc[];
  readonly df: Map<string, number>;
  readonly avgLength: number;
  readonly language: string;
  /** Topics to suggest when nothing matches at all. */
  readonly topics: AskTopic[];
}

const K1 = 1.2;
const B = 0.75;
/** Words in a section title count this many times. */
const TITLE_WEIGHT = 2;

function addTerms(tf: Map<string, number>, text: string, weight: number): number {
  let length = 0;
  for (const stems of textTerms(text)) {
    for (const term of stems) tf.set(term, (tf.get(term) ?? 0) + weight);
    length += weight;
  }
  return length;
}

/** The search index for one pack: every lesson section and every fact. */
export function buildAskIndex(input: {
  lessons: Lesson[];
  facts: Fact[];
  manifest?: Pick<PackManifest, 'language' | 'units'>;
}): AskIndex {
  const lessonTitles = new Map<string, string>();
  for (const unit of input.manifest?.units ?? []) {
    for (const lesson of unit.lessons) lessonTitles.set(lesson.id, lesson.title);
  }
  for (const lesson of input.lessons) {
    lessonTitles.set(lesson.id, lesson.title);
    if (!lessonTitles.has(lesson.sourceLessonId)) {
      lessonTitles.set(lesson.sourceLessonId, lesson.title);
    }
  }

  const docs: Doc[] = [];
  /** fact id → the section that teaches it (teaching kinds first). */
  const sectionOfFact = new Map<string, Doc>();
  for (const lesson of input.lessons) {
    lesson.sections.forEach((section, i) => {
      const tf = new Map<string, number>();
      const title = section.title ?? '';
      const text = plainText(section.body);
      const length = addTerms(tf, title, TITLE_WEIGHT) + addTerms(tf, text, 1);
      if (length === 0) return;
      const id = `${lesson.id}#${i}`;
      const doc: Doc = {
        id,
        kind: 'section',
        source: {
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          ...(section.title ? { sectionTitle: section.title } : {}),
        },
        text,
        section: { title: section.title ?? lesson.title, body: section.body },
        place: id,
        tf,
        length,
      };
      docs.push(doc);
      const teaches = TEACHING.has(section.kind);
      for (const factId of section.factIds) {
        const known = sectionOfFact.get(factId);
        if (!known || (teaches && !TEACHING.has(kindOf(input.lessons, known)))) {
          sectionOfFact.set(factId, doc);
        }
      }
    });
  }
  for (const fact of input.facts) {
    const tf = new Map<string, number>();
    const length = addTerms(tf, fact.statement, 1);
    if (length === 0) continue;
    const section = sectionOfFact.get(fact.id);
    const lessonTitle =
      section?.source.lessonTitle ?? lessonTitles.get(fact.lessonId) ?? fact.lessonId;
    docs.push({
      id: fact.id,
      kind: 'fact',
      source: {
        lessonId: section?.source.lessonId ?? fact.lessonId,
        lessonTitle,
        ...(section?.source.sectionTitle ? { sectionTitle: section.source.sectionTitle } : {}),
      },
      text: fact.statement,
      ...(section?.section ? { section: section.section } : {}),
      place: section?.place ?? fact.id,
      tf,
      length,
    });
  }

  const df = new Map<string, number>();
  for (const doc of docs) for (const term of doc.tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const avgLength = docs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, docs.length);

  const topics: AskTopic[] = [];
  for (const lesson of input.lessons) {
    const section = lesson.sections.find((s) => TEACHING.has(s.kind) && s.title);
    topics.push({ title: section?.title ?? lesson.title, lessonTitle: lesson.title });
  }
  if (topics.length === 0) {
    for (const [, title] of lessonTitles) {
      if (!topics.some((t) => t.title === title)) topics.push({ title, lessonTitle: title });
    }
  }
  return {
    docs,
    df,
    avgLength,
    language: input.manifest?.language ?? 'en',
    topics: topics.slice(0, 3),
  };
}

const TEACHING = new Set(['explain', 'example', 'remember', 'picture-this', 'did-you-know']);
function kindOf(lessons: Lesson[], doc: Doc): string {
  const [lessonId, index] = doc.id.split('#');
  return lessons.find((l) => l.id === lessonId)?.sections[Number(index)]?.kind ?? '';
}

function idf(index: AskIndex, term: string): number {
  const n = index.docs.length;
  const df = index.df.get(term) ?? 0;
  return Math.log(1 + (n - df + 0.5) / (df + 0.5));
}

/**
 * The question's terms. For each word: the first stem the notes know; else a known word that
 * starts the same way (4 letters or more: "evaporat…"); else the word itself (unknown, counts
 * against the coverage).
 */
function queryTerms(index: AskIndex, question: string): { term: string; weight: number }[][] {
  const seen = new Set<string>();
  const out: { term: string; weight: number }[][] = [];
  for (const { word } of wordsIn(question)) {
    const stems = termsOf(word);
    if (stems.length === 0) continue;
    const key = stems[0] ?? '';
    if (seen.has(key)) continue;
    seen.add(key);
    const known = stems.find((s) => index.df.has(s));
    if (known) {
      out.push([{ term: known, weight: 1 }]);
      continue;
    }
    const close =
      key.length >= 4
        ? [...index.df.keys()]
            .filter((t) => t.length >= 4 && (t.startsWith(key) || key.startsWith(t)))
            .slice(0, 5)
        : [];
    out.push(
      close.length > 0 ? close.map((term) => ({ term, weight: 0.7 })) : [{ term: key, weight: 1 }],
    );
  }
  return out;
}

/** Searches the notes for an answer to a typed question. */
export function askNotes(index: AskIndex, question: string, options: AskOptions = {}): AskResult {
  const minCoverage = options.minCoverage ?? 0.5;
  const words = queryTerms(index, question.slice(0, 500));
  if (words.length === 0) {
    return { found: false, question, closest: index.topics, empty: true };
  }
  // A word's importance: its rarest known form (unknown words weigh as the rarest of all).
  const maxIdf = Math.log(1 + (index.docs.length + 0.5) / 0.5);
  const importance = words.map((alts) =>
    Math.max(...alts.map((a) => (index.df.has(a.term) ? idf(index, a.term) : maxIdf))),
  );
  const total = importance.reduce((s, v) => s + v, 0);

  const scored = index.docs
    .map((doc) => {
      let score = 0;
      let covered = 0;
      words.forEach((alts, i) => {
        let best = 0;
        for (const { term, weight } of alts) {
          const tf = doc.tf.get(term);
          if (!tf) continue;
          const norm = tf + K1 * (1 - B + (B * doc.length) / index.avgLength);
          best = Math.max(best, weight * idf(index, term) * ((tf * (K1 + 1)) / norm));
        }
        if (best > 0) {
          score += best;
          covered += importance[i] ?? 0;
        }
      });
      return { doc, score, coverage: total > 0 ? covered / total : 0 };
    })
    .filter((s) => s.score > 0)
    // Coverage first (answers the whole question), then BM25.
    .sort((a, b) => b.coverage - a.coverage || b.score - a.score);

  const terms = new Set(words.flat().map((a) => a.term));
  const best = scored[0];
  if (!best || best.coverage < minCoverage) {
    const closest: AskTopic[] = [];
    for (const { doc } of scored) {
      const title = doc.source.sectionTitle ?? doc.source.lessonTitle;
      if (!closest.some((t) => t.title === title)) {
        closest.push({ title, lessonTitle: doc.source.lessonTitle });
      }
      if (closest.length === 3) break;
    }
    for (const topic of index.topics) {
      if (closest.length >= 2) break;
      if (!closest.some((t) => t.title === topic.title)) closest.push(topic);
    }
    return { found: false, question, closest };
  }

  const chars = options.snippetChars ?? 320;
  const hit = (s: (typeof scored)[number]): AskHit => {
    const window = bestWindow(s.doc.text, terms, chars);
    return {
      id: s.doc.id,
      kind: s.doc.kind,
      source: s.doc.source,
      snippet: highlight(window, terms),
      text: window,
      ...(s.doc.section ? { section: s.doc.section } : {}),
      score: Math.round(s.score * 1000) / 1000,
      coverage: Math.round(s.coverage * 1000) / 1000,
    };
  };
  const places = new Set([best.doc.place]);
  const more: AskHit[] = [];
  for (const s of scored.slice(1)) {
    if (more.length >= (options.more ?? 2)) break;
    if (s.coverage < minCoverage / 2 || places.has(s.doc.place)) continue;
    places.add(s.doc.place);
    more.push(hit(s));
  }
  return { found: true, question, best: hit(best), more };
}

/** Sentences, kept with their end mark. */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?؟؛])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function matchedIn(text: string, terms: Set<string>): Set<string> {
  const found = new Set<string>();
  for (const stems of textTerms(text)) for (const s of stems) if (terms.has(s)) found.add(s);
  return found;
}

/** The one or two sentences in a row that hold the most question words. */
export function bestWindow(text: string, terms: Set<string>, maxChars = 320): string {
  const parts = sentences(text);
  if (parts.length <= 1) return text.trim();
  let best = { text: parts[0] ?? '', found: -1 };
  for (let i = 0; i < parts.length; i++) {
    for (const size of [1, 2]) {
      const slice = parts.slice(i, i + size);
      if (slice.length < size) continue;
      const joined = slice.join(' ');
      if (size > 1 && joined.length > maxChars) continue;
      const found = matchedIn(joined, terms).size;
      // A second sentence only when it adds a question word.
      if (found > best.found || (found === best.found && joined.length < best.text.length)) {
        if (size === 1 || found > matchedIn(slice[0] ?? '', terms).size) {
          best = { text: joined, found };
        }
      }
    }
  }
  return best.text;
}

/** Splits a text into plain and matched pieces. */
export function highlight(text: string, terms: Set<string>): Highlight[] {
  const out: Highlight[] = [];
  let at = 0;
  for (const { word, start, end } of wordsIn(text)) {
    if (!termsOf(word).some((s) => terms.has(s))) continue;
    if (start > at) out.push({ text: text.slice(at, start) });
    out.push({ text: text.slice(start, end), hit: true });
    at = end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/**
 * "Ask your own AI": a prompt with the question and the passages found, so any AI chat answers
 * from the notes. Instructions in English; the answer in the pack's language.
 */
export function askOwnAiPrompt(options: {
  question: string;
  language: string;
  packTitle?: string;
  passages: { source: AskSource; text: string }[];
}): string {
  const lang = options.language.startsWith('ar') ? 'Arabic (Modern Standard Arabic)' : 'English';
  const notes = options.passages
    .map((p, i) => {
      const where = [p.source.lessonTitle, p.source.sectionTitle].filter(Boolean).join(' › ');
      return `[${i + 1}] ${where}\n${p.text}`;
    })
    .join('\n\n');
  return [
    `I am a student. Answer my question using ONLY my study notes below${options.packTitle ? ` (from "${options.packTitle}")` : ''}.`,
    `- Answer in ${lang}, in 2-4 short, friendly sentences a child can understand.`,
    '- Say which passage you used, like [1].',
    '- If the notes do not answer the question, say so honestly and do not invent anything.',
    '',
    `My question: ${options.question.trim()}`,
    '',
    'My notes:',
    notes || '(nothing close was found in my notes)',
  ].join('\n');
}
