/**
 * Word check: words in the lessons and questions that are not in the source but look like a
 * misspelling of a word that is. AI writers make these typos (the tester packs had «السنوبية»
 * for «الجنوبية» and «الممتوسط» for «المتوسط»), and they are easy to miss by eye.
 *
 * Arabic words are often one letter apart on purpose (يكون / تكون, كوكب / كواكب), so the rules
 * are strict and only near misses are reported, never every new word:
 * - the word is compared whole, after taking off only a leading article or conjunction (ال، و، ب…);
 * - the core is at least 5 letters, and the source never uses the word;
 * - one letter changed (not the last), or one added or removed inside the word, and not a letter
 *   that Arabic adds for grammar (ا و ي ه ت ن);
 * - or a letter written twice in a row where the source word has it once.
 * It is a list for a person to look at, not an automatic fix.
 */

/** Harakat, the dagger alef and the tatweel. */
const MARKS = /[ً-ْٰـ]/g;
const ARABIC = /[؀-ۿ]/;
/** Letters Arabic adds or changes for grammar: a difference in one of these is not a typo. */
const GRAMMAR = new Set(['ا', 'و', 'ي', 'ه', 'ت', 'ن']);
/** Leading article and conjunctions, longest first (وبال، وال، بال، فال، كال، لل، ال، و، ف، ب، ك، ل). */
const PREFIXES = ['وبال', 'وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ف', 'ب', 'ك', 'ل'];
/** Shortest core compared (shorter words are too often one letter from another real word). */
const MIN_CORE = 5;

/** Lower case, no diacritics, one form of alef, ى as ي and ة as ه. */
export function normalizeWord(word: string): string {
  return word
    .normalize('NFC')
    .replace(MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

/** The words of a text (letters only): as written (without diacritics) and normalised. */
function tokens(text: string): { written: string; word: string }[] {
  return (text.match(/[\p{L}\p{M}]+/gu) ?? [])
    .map((t) => ({ written: t.replace(MARKS, ''), word: normalizeWord(t) }))
    .filter((t) => t.word.length >= 2);
}

/** The words of a text (letters only), normalised. */
export function wordsOf(text: string): string[] {
  return tokens(text).map((t) => t.word);
}

/** The word without a leading article or conjunction (Arabic only; at least 3 letters left). */
export function core(word: string): string {
  if (!ARABIC.test(word)) return word;
  const p = PREFIXES.find((p) => word.startsWith(p) && word.length - p.length >= 3);
  return p ? word.slice(p.length) : word;
}

/** True when `written` looks like a misspelling of `meant` (see the rules above). */
export function looksMisspelt(written: string, meant: string): boolean {
  if (written === meant || written.length < MIN_CORE || meant.length < MIN_CORE) return false;
  const last = Math.max(written.length, meant.length) - 1;
  if (written.length === meant.length) {
    let at = -1;
    for (let i = 0; i < written.length; i++) {
      if (written[i] === meant[i]) continue;
      if (at >= 0) return false;
      at = i;
    }
    const a = written[at] ?? '';
    const b = meant[at] ?? '';
    return at < last && !GRAMMAR.has(a) && !GRAMMAR.has(b);
  }
  const [long, short] = written.length > meant.length ? [written, meant] : [meant, written];
  if (long.length - short.length !== 1) return false;
  for (let i = 0; i < long.length; i++) {
    if (long.slice(0, i) + long.slice(i + 1) !== short) continue;
    const letter = long[i] ?? '';
    // A letter typed twice («الممتوسط»): a typo wherever it is, when the written word is longer.
    const doubled = long === written && (long[i - 1] === letter || long[i + 1] === letter);
    if (doubled) return true;
    if (i > 0 && i < last && !GRAMMAR.has(letter)) return true;
  }
  return false;
}

export interface WordIssue {
  /** The word as written (without diacritics). */
  word: string;
  /** The source word it is probably meant to be, as the source writes it. */
  near: string;
  /** Where it appears: lesson and question ids. */
  places: string[];
}

/** A piece of pack text to check, and where it is. */
export interface PlacedText {
  place: string;
  text: string;
}

/**
 * The likely misspellings in `texts`, compared with the words of `source`. `extraKnown`: more
 * words that are fine (the pack's title, for example).
 */
export function wordCheck(source: string, texts: PlacedText[], extraKnown = ''): WordIssue[] {
  const known = new Map<string, string>();
  for (const t of [...tokens(source), ...tokens(extraKnown)]) {
    if (!known.has(core(t.word))) known.set(core(t.word), t.written);
  }
  // Known cores by length, so each word is only compared with cores of about its length.
  const byLength = new Map<number, string[]>();
  for (const c of known.keys()) {
    const list = byLength.get(c.length) ?? [];
    list.push(c);
    byLength.set(c.length, list);
  }

  const issues = new Map<string, WordIssue>();
  const verdicts = new Map<string, string | null>();
  for (const { place, text } of texts) {
    for (const { written, word } of tokens(text)) {
      let near = verdicts.get(word);
      if (near === undefined) {
        near = nearMiss(word, known, byLength);
        verdicts.set(word, near);
      }
      if (near === null) continue;
      const issue = issues.get(word) ?? { word: written, near, places: [] };
      if (!issue.places.includes(place)) issue.places.push(place);
      issues.set(word, issue);
    }
  }
  return [...issues.values()];
}

function nearMiss(
  word: string,
  known: Map<string, string>,
  byLength: Map<number, string[]>,
): string | null {
  const form = core(word);
  if (known.has(form)) return null;
  for (const len of [form.length, form.length - 1, form.length + 1]) {
    for (const k of byLength.get(len) ?? []) {
      if (looksMisspelt(form, k)) return known.get(k) ?? k;
    }
  }
  return null;
}
