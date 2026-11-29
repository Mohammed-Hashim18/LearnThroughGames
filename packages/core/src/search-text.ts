/**
 * Words for searching notes ("Ask the companion"): Arabic and English, no dictionary, no IO.
 *
 * Arabic: vowel marks and tatweel go, أ إ آ ٱ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي, the article and
 * common prefixes (ال، وال، بال، لل، و، ب، ل، ف، ك) and light suffixes (ها، ات، ون، ين، ه…) are
 * removed, and broken plurals get a shared shape (قلوب ~ قلب, see brokenPluralShape). English: lower case and a small stemmer (planets → planet, forming → form).
 * Question words and other very common words are skipped in both languages.
 */

const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]/g;

/** One word (or a whole text) in the form used for comparing: no marks, one spelling. */
export function normalizeWord(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/’/g, "'");
}

/** Words as they are written in the text, with where they start (for highlighting). */
const WORD = /[\p{L}\p{N}\p{M}ـ]+(?:'[\p{L}]+)?/gu;

export function wordsIn(text: string): { word: string; start: number; end: number }[] {
  return [...text.replace(/’/g, "'").matchAll(WORD)].map((m) => ({
    word: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

const STOP_EN = new Set(
  `a an the is are was were be been being am do does did doing done have has had having of in on
  at to for from by with about as into than then and or but not no nor so if it its it's this that
  these those there here what which who whom whose why how when where i me my mine you your we us
  our they them their he him his she her can could would should will shall may might must very
  just also some any all each every much many more most such own same other tell explain please
  mean means meant know get got really thing things something does doesn't don't isn't aren't
  didn't happen happens`.split(/\s+/),
);

// Normalised forms (see normalizeWord).
const STOP_AR = new Set(
  `من في على علي الى الي عن ما ماذا لماذا لما كيف هل هو هي هم هن هما انا انت انتم نحن هذا هذه ذلك
  تلك هولاء الذي التي الذين اللذان اللتان ان او ام ثم قد لقد لا لم لن كان كانت يكون تكون مع عند كل
  بعض اي ايه اين متى كم مثل بين حتى اذا اذ لكن لكنه بل ليس ليست غير ايضا جدا فقط يا لي له لها لهم
  به بها فيه فيها منه منها عليه عليها ذا هنا هناك عما مما نعم اريد اعرف اشرح قل يعني`.split(/\s+/),
);

const isArabic = (word: string) => /[؀-ۿ]/.test(word);

/** True for words that say nothing about the topic ("why", "the", «لماذا», «في»). */
export function isStopWord(normalized: string): boolean {
  if (STOP_EN.has(normalized) || STOP_AR.has(normalized)) return true;
  // «وهي», «فما»: a joined و / ف before a common word.
  return /^[وف]/.test(normalized) && STOP_AR.has(normalized.slice(1));
}

const AR_PREFIXES = ['وال', 'بال', 'كال', 'فال', 'لل', 'ال'];
const AR_SUFFIXES = ['ها', 'ان', 'ات', 'ون', 'ين', 'يه', 'ه', 'ي'];

function arabicSuffixes(word: string): string {
  let w = word;
  for (const suffix of AR_SUFFIXES) {
    const keep = suffix.length === 1 ? 3 : 2;
    if (w.endsWith(suffix) && w.length - suffix.length >= keep) w = w.slice(0, -suffix.length);
  }
  return w;
}

/**
 * Arabic stems for one normalised word, best first. A single first letter و ب ل ف ك can be a
 * prefix ("وبحر") or part of the word ("فراشه"), so both forms are given when it is unclear.
 */
function arabicStems(word: string): string[] {
  if (word.length <= 2) return [word];
  for (const prefix of AR_PREFIXES) {
    if (word.startsWith(prefix) && word.length - prefix.length >= 2) {
      return [arabicSuffixes(word.slice(prefix.length))];
    }
  }
  const whole = arabicSuffixes(word);
  if (word.length >= 4 && /^[وفبلك]/.test(word)) {
    const rest = word.slice(1);
    // «والـ» after a letter: «وبالماء» → «ماء».
    const inner = AR_PREFIXES.find((p) => rest.startsWith(p) && rest.length - p.length >= 2);
    const stripped = arabicSuffixes(inner ? rest.slice(inner.length) : rest);
    return stripped === whole ? [whole] : [whole, stripped];
  }
  return [whole];
}

/**
 * The common shape behind an Arabic broken plural and its singular, or undefined. Both sides of
 * a match get it, so «قلوب» meets «قلب», «جبال» «جبل», «أقلام» «قلم», «مدارس» «مدرسة», «كواكب»
 * «كوكب», «رسائل» «رسالة», «حدائق» «حديقة». No dictionary: a few patterns (فعول، فعال، فعيل،
 * أفعال، مفاعل، فعائل) on the stem; a rare wrong match only adds a weak search term.
 */
export function brokenPluralShape(stem: string): string | undefined {
  const c = [...stem];
  if (c.length === 5 && c[0] === 'ا' && c[3] === 'ا') return `${c[1]}${c[2]}${c[4]}`; // أفعال
  if (c.length === 5 && c[2] === 'ا' && c[3] === 'ي') return `${c[0]}${c[1]}${c[4]}`; // فعائل
  if (c.length === 5 && c[2] === 'ا') return `${c[0]}${c[1]}${c[3]}${c[4]}`; // مفاعل
  if (c.length === 4 && 'اوي'.includes(c[2] ?? '')) return `${c[0]}${c[1]}${c[3]}`; // فعال، فعول، فعيل
  return undefined;
}

const VOWEL = /[aeiouy]/;
const undouble = (w: string) => (/([^aeiouslz])\1$/.test(w) && w.length > 3 ? w.slice(0, -1) : w);

/** A small English stemmer: enough that "planets", "forming", "formed" meet "planet", "form". */
export function stemEnglish(word: string): string {
  let w = word.replace(/'s$/, '').replace(/'$/, '');
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/(ss|us|is)$/.test(w)) {
    // glass, virus, axis: not plurals
  } else if (/(sh|ch|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s')) w = w.slice(0, -1);
  // evaporation, evaporates, evaporated → evapor
  if (w.endsWith('ation') && w.length >= 8) return w.slice(0, -5);
  if (w.endsWith('ing') && w.length >= 6 && VOWEL.test(w.slice(0, -3))) {
    w = undouble(w.slice(0, -3));
  } else if (w.endsWith('ed') && w.length >= 5 && VOWEL.test(w.slice(0, -2))) {
    w = undouble(w.slice(0, -2));
  } else if (w.endsWith('est') && w.length >= 7) {
    w = undouble(w.slice(0, -3));
  } else if (w.endsWith('ly') && w.length >= 6) {
    w = w.slice(0, -2);
  }
  if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith('at') && w.length >= 7) w = w.slice(0, -2);
  if (w.endsWith('y') && w.length > 4) w = `${w.slice(0, -1)}i`;
  return w;
}

/**
 * The search terms for one word as written: none for a stop word, else its stems (best first;
 * Arabic may give two, see arabicStems).
 */
export function termsOf(word: string): string[] {
  const normalized = normalizeWord(word);
  if (normalized.length === 0 || isStopWord(normalized)) return [];
  if (isArabic(normalized)) {
    const stems = arabicStems(normalized);
    if (stems.some((s) => isStopWord(s))) return [];
    // The broken-plural shape comes last: the exact stem still wins when the notes have it.
    const shapes = stems.map(brokenPluralShape).filter((s): s is string => s !== undefined);
    return [...new Set([...stems, ...shapes])];
  }
  if (/^\p{N}+$/u.test(normalized)) return [normalized];
  if (normalized.length < 2) return [];
  return [stemEnglish(normalized)];
}

/** Every term in a text, one entry per word (each entry: that word's candidate stems). */
export function textTerms(text: string): string[][] {
  return wordsIn(text)
    .map((w) => termsOf(w.word))
    .filter((terms) => terms.length > 0);
}

/** Plain text from a lesson section's Markdown (bold, headings, links, list marks removed). */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/\*\*|__|`|~~/g, '')
    .replace(/(^|\s)[*_](\S)/g, '$1$2')
    .replace(/(\S)[*_](?=\s|$|[.,!?؟،])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();
}
