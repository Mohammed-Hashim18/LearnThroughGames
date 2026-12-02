/**
 * Wake word ("hey buddy", "يا رفيق"): the microphone listens on the PC only, a short bit of
 * speech at a time is turned into text locally (Whisper tiny), and only when it starts with the
 * wake phrase does a live session open. Nothing goes online before that.
 */

export const DEFAULT_WAKE_WORDS = [
  'hey buddy',
  'hi buddy',
  'ok buddy',
  'okay buddy',
  'hey bud',
  'يا رفيق',
  'هاي رفيق',
  'يا رفيقي',
];

/** Lowercase words without punctuation, Arabic diacritics or letter variants. */
export function wakeWords(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '') // harakat, dagger alef, tatweel
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Edit distance, for words Whisper hears slightly wrong ("buddy" → "body", "budy"). */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j] ?? 0;
      row[j] = Math.min(
        (row[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = old;
    }
  }
  return row[b.length] ?? 0;
}

/** Whisper tiny often gets a letter or two wrong ("buddy" → "body", "bady", "buddie"). */
const close = (heard: string, wanted: string) =>
  heard === wanted ||
  (wanted.length >= 4 && distance(heard, wanted) <= (wanted.length >= 5 ? 2 : 1));

export interface WakeMatch {
  matched: boolean;
  /** What the player said after the wake phrase ("hey buddy, why is it blue?" → "why is it blue"). */
  rest: string;
}

/**
 * Whether the text starts with one of the wake phrases (within the first few words, so "um, hey
 * buddy" counts), allowing one wrong letter in longer words. "يارفيق" written as one word counts.
 */
export function matchWake(
  text: string,
  phrases: readonly string[] = DEFAULT_WAKE_WORDS,
): WakeMatch {
  const heard = wakeWords(text);
  for (const phrase of phrases) {
    const wanted = wakeWords(phrase);
    if (wanted.length === 0) continue;
    const joined = wanted.join('');
    for (let start = 0; start <= Math.min(3, heard.length - 1); start++) {
      // Word by word…
      if (
        wanted.every((w, i) => heard[start + i] !== undefined && close(heard[start + i] ?? '', w))
      ) {
        return { matched: true, rest: heard.slice(start + wanted.length).join(' ') };
      }
      // …or written as one word ("يارفيق", "heybuddy").
      const one = heard[start] ?? '';
      if (
        wanted.length > 1 &&
        (one === joined || (joined.length >= 4 && distance(one, joined) <= 1))
      ) {
        return { matched: true, rest: heard.slice(start + 1).join(' ') };
      }
    }
  }
  return { matched: false, rest: '' };
}

/** The phrases from the setting (comma list), or the built-in ones when it is empty. */
export function wakePhrases(setting: string): string[] {
  const own = setting
    .split(/[,،]/)
    .map((p) => p.trim())
    .filter(Boolean);
  return own.length > 0 ? own : DEFAULT_WAKE_WORDS;
}
