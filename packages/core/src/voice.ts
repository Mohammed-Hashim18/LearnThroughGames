import type { Answer, ChallengeView } from '@game-learning/protocol';
import { levenshtein, normalizeText, textMatches } from './grading.ts';

/**
 * Voice answers: turns what the player said (a speech-recognition transcript, Arabic or
 * English) into an answer for the question on screen. Pure functions, so every screen can use
 * them and tests need no microphone.
 *
 * Rule: when in doubt, do not answer. The screen then says "didn't catch that, try again".
 */
export type SpokenAnswer =
  | { ok: true; answer: Answer; via: 'text' | 'position' | 'word' }
  | {
      ok: false;
      /**
       * empty: nothing usable was said; no-match: nothing fits; ambiguous: two answers fit;
       * unsupported: this kind is not answered by voice; removed: a choice a hint took away.
       */
      reason: 'empty' | 'no-match' | 'ambiguous' | 'unsupported' | 'removed';
    };

/** Question kinds that can be answered by voice (ordering and matching: not in this version). */
export const VOICE_KINDS: readonly ChallengeView['kind'][] = [
  'multiple-choice',
  'true-false',
  'typed',
];

export const canAnswerByVoice = (kind: ChallengeView['kind']): boolean =>
  VOICE_KINDS.includes(kind);

export function matchSpokenAnswer(
  transcript: string,
  view: ChallengeView,
  options: { removedChoices?: readonly number[] } = {},
): SpokenAnswer {
  const cleaned = withoutNoise(transcript);
  if (spokenWords(cleaned).length === 0) return { ok: false, reason: 'empty' };
  switch (view.kind) {
    case 'multiple-choice':
      return matchChoice(cleaned, view.choices, options.removedChoices ?? []);
    case 'true-false':
      return matchBoolean(cleaned);
    case 'typed': {
      const value = typedValue(cleaned);
      return value
        ? { ok: true, answer: { kind: 'text', value }, via: 'text' }
        : { ok: false, reason: 'empty' };
    }
    default:
      return { ok: false, reason: 'unsupported' };
  }
}

// ─── Words ─────────────────────────────────────────────────────────────────────

/**
 * Lower-case words with Arabic spelling variants unified (like normalizeText) and Arabic
 * digits as 0-9, but keeping short words such as "a" (a choice letter) and "no".
 */
export function spokenWords(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((w) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w));
}

/** Things speech recognisers write for silence or noise, not words the player said. */
const NOISE_PHRASES = [
  'thank you',
  'thanks for watching',
  'thank you for watching',
  'you',
  'شكرا',
  'شكرا لكم',
  'شكرا للمشاهده',
  'اشتركوا في القناه',
  'ترجمه نانسي قنقر',
];

function withoutNoise(transcript: string): string {
  // [BLANK_AUDIO], (music), *laughs*, ♪
  const text = transcript.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪/g, ' ').trim();
  return NOISE_PHRASES.includes(spokenWords(text).join(' ')) ? '' : text;
}

/** Number words, by value (after spokenWords: ال removed, ة → ه, أ → ا, ى → ي). */
const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  صفر: 0,
  واحد: 1,
  واحده: 1,
  اثنان: 2,
  اثنين: 2,
  اتنين: 2,
  اثنتان: 2,
  اثنتين: 2,
  ثنين: 2,
  ثلاثه: 3,
  ثلاث: 3,
  تلاته: 3,
  تلات: 3,
  اربعه: 4,
  اربع: 4,
  خمسه: 5,
  خمس: 5,
  سته: 6,
  ست: 6,
  سبعه: 7,
  سبع: 7,
  ثمانيه: 8,
  ثماني: 8,
  ثمان: 8,
  تسعه: 9,
  تسع: 9,
  عشره: 10,
  عشر: 10,
};

/** Ordinals and choice letters: always mean a position. */
const POSITION_WORDS: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  '1st': 1,
  '2nd': 2,
  '3rd': 3,
  '4th': 4,
  '5th': 5,
  '6th': 6,
  اول: 1,
  اولي: 1,
  ثاني: 2,
  ثانيه: 2,
  ثالث: 3,
  ثالثه: 3,
  رابع: 4,
  رابعه: 4,
  خامس: 5,
  خامسه: 5,
  سادس: 6,
  سادسه: 6,
};

/** Choice letters: A B C D E F, and the Arabic order أ ب ج د هـ و (as letters or names). */
const LETTERS: Record<string, number> = {
  a: 1,
  b: 2,
  c: 3,
  d: 4,
  e: 5,
  f: 6,
  bee: 2,
  see: 3,
  sea: 3,
  dee: 4,
  ا: 1,
  الف: 1,
  ب: 2,
  باء: 2,
  با: 2,
  ج: 3,
  جيم: 3,
  د: 4,
  دال: 4,
  ه: 5,
  هاء: 5,
  و: 6,
  واو: 6,
};

/** Words that sound like a number when said alone ("for" → 4). Only used for a bare answer. */
const SOUNDS_LIKE: Record<string, number> = { won: 1, to: 2, too: 2, tree: 3, for: 4, fore: 4 };

/** Words around an answer that carry no meaning ("the answer is", "number", "الخيار"). */
const FILLER = new Set([
  'the',
  'answer',
  'is',
  'its',
  'it',
  'i',
  'think',
  'say',
  'pick',
  'choose',
  'take',
  'go',
  'with',
  'ill',
  'my',
  'final',
  'that',
  'thats',
  'please',
  'um',
  'uh',
  'hmm',
  'ok',
  'okay',
  'so',
  'maybe',
  'option',
  'choice',
  'number',
  'letter',
  'جواب',
  'اجابه',
  'هو',
  'هي',
  'خيار',
  'اختيار',
  'رقم',
  'حرف',
  'اختار',
  'اخترت',
  'انا',
  'اظن',
  'اعتقد',
  'يمكن',
  'ممكن',
  'لو',
  'سمحت',
  'طيب',
  'يعني',
]);

/** Words that make a position explicit ("number two", "الخيار الثاني"). */
const POSITION_MARKERS = new Set([
  'option',
  'choice',
  'number',
  'letter',
  'خيار',
  'اختيار',
  'رقم',
  'حرف',
]);

/**
 * The position (1-based) a short phrase names, if it is only a position: "2", "two", "second",
 * "the second one", "B", "number 2", "الخيار الثاني", "رقم اثنين". `explicit`: an ordinal, a
 * letter or a marker word was used (not just a bare number).
 */
export function spokenPosition(text: string): { position: number; explicit: boolean } | undefined {
  const words = spokenWords(text);
  let explicit = words.some((w) => POSITION_MARKERS.has(w));
  let rest = words.filter((w) => !FILLER.has(w));
  // "the second one", "first one": drop the trailing "one" when something else is left.
  if (rest.length === 2 && rest[1] === 'one') rest = rest.slice(0, 1);
  if (rest.length !== 1) return undefined;
  const word = rest[0] as string;
  let position: number | undefined;
  if (/^\d{1,2}$/.test(word)) position = Number(word);
  else if (word in POSITION_WORDS) {
    position = POSITION_WORDS[word];
    explicit = true;
  } else if (word in LETTERS) {
    position = LETTERS[word];
    explicit = true;
  } else if (word in NUMBER_WORDS) position = NUMBER_WORDS[word];
  else if (word in SOUNDS_LIKE && words.length === 1) position = SOUNDS_LIKE[word];
  return position !== undefined && position >= 1 ? { position, explicit } : undefined;
}

/** Number words as digits, so "eight" matches a choice written "8" (and "ثمانية" too). */
function withDigits(normalized: string): string {
  return normalized
    .split(' ')
    .map((w) => (w in NUMBER_WORDS ? String(NUMBER_WORDS[w]) : w))
    .join(' ');
}

// ─── Multiple choice ──────────────────────────────────────────────────────────

/** Leading phrases before the answer itself ("the answer is …", "الجواب هو …"). */
const PREFACE =
  /^\s*(?:(?:um+|uh+|hmm+|ok(?:ay)?|so|well)[,\s]+)*(?:(?:i\s+think|i\s+guess|maybe|my\s+answer\s+is|my\s+final\s+answer\s+is|the\s+answer\s+is|answer|it['’]?s|it\s+is|that['’]?s|that\s+is|i\s+choose|i\s+pick|i\s+say)[,:\s]+)+|^\s*(?:(?:اعتقد|أعتقد|اظن|أظن|ربما|يمكن)\s+(?:ان|أن|انه|أنه|انها|أنها)?\s*)?(?:(?:الجواب|الإجابة|الاجابة|الإجابه|الاجابه|جوابي|إجابتي|اجابتي)\s*(?:هو|هي)?[,:،\s]+)?/iu;

function withoutPreface(text: string): string {
  const stripped = text.replace(PREFACE, '');
  return stripped.trim() || text.trim();
}

function containsPhrase(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

function matchChoice(text: string, choices: string[], removed: readonly number[]): SpokenAnswer {
  const pick = (index: number, via: 'text' | 'position'): SpokenAnswer =>
    removed.includes(index)
      ? { ok: false, reason: 'removed' }
      : { ok: true, answer: { kind: 'choice', index }, via };
  const available = choices.map((_, i) => i).filter((i) => !removed.includes(i));
  const position = spokenPosition(text);
  const inRange = position && position.position <= choices.length ? position : undefined;

  // 1. An explicit position: "number two", "the second one", "B", "الخيار الثاني".
  if (inRange?.explicit) return pick(inRange.position - 1, 'position');

  const said = normalizeText(withoutPreface(text));
  const saidAll = normalizeText(text);
  const forms = [...new Set([said, saidAll, withDigits(said), withDigits(saidAll)])];
  const choiceForms = choices.map((c) => normalizeText(c));

  // 2. The text of a choice, exactly.
  // (Every choice here, so a choice a hint removed is refused rather than guessed around.)
  const exact = choices.map((_, i) => i).filter((i) => forms.includes(choiceForms[i] as string));
  if (exact.length === 1) return pick(exact[0] as number, 'text');
  if (exact.length > 1) return { ok: false, reason: 'ambiguous' };

  // 3. A bare number: "two", "2", "اثنين".
  if (inRange) return pick(inRange.position - 1, 'position');
  if (position) return { ok: false, reason: 'no-match' };

  // 4. The text of a choice with a small slip ("Jupitor").
  const close = available.filter((i) => forms.some((f) => textMatches(f, choices[i] as string)));
  if (close.length === 1) return pick(close[0] as number, 'text');
  if (close.length > 1) return { ok: false, reason: 'ambiguous' };

  // 5. A choice said inside a sentence ("I think it is the Sun, yes").
  const inside = available.filter((i) => {
    const c = choiceForms[i] as string;
    return c.length > 0 && forms.some((f) => containsPhrase(f, c));
  });
  // "Mars" and "Mars and Venus" both inside: the longer one was meant.
  const longest = inside.filter(
    (i) =>
      !inside.some(
        (j) =>
          j !== i &&
          (choiceForms[j] as string).length > (choiceForms[i] as string).length &&
          containsPhrase(choiceForms[j] as string, choiceForms[i] as string),
      ),
  );
  if (longest.length === 1) return pick(longest[0] as number, 'text');
  if (longest.length > 1) return { ok: false, reason: 'ambiguous' };

  // 6. Close enough, and clearly closer than any other choice: speech recognisers mishear
  // ("Jupyter", "الحيطان" for "الحيتان"), so the nearest choice is taken when it stands out.
  const nearest = closestChoice(forms, choiceForms, available);
  if (nearest !== undefined) return pick(nearest, 'text');
  return { ok: false, reason: 'no-match' };
}

/** How sure a near miss must be (0..1), and how far ahead of the next choice. */
const NEAR_ENOUGH = 0.6;
const CLEAR_LEAD = 0.2;

/**
 * Letters speech recognisers swap for one another, written as one: Arabic letters that sound
 * alike (ت ط, د ض ذ ظ, س ص ث, ه ح, ء ع ا, ق ك) and English spellings (ph f, ck k, y i…).
 */
function soundForm(text: string): string {
  return text
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/(.)\1+/g, '$1')
    .replace(/ط/g, 'ت')
    .replace(/[ضذظ]/g, 'د')
    .replace(/[صث]/g, 'س')
    .replace(/ح/g, 'ه')
    .replace(/[ءعؤئ]/g, 'ا')
    .replace(/ق/g, 'ك');
}

function similarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 0 : 1 - levenshtein(a, b) / longest;
}

/** Best likeness of a choice to any run of words in what was said (about the choice's size). */
function likeness(said: string, choice: string): number {
  const words = said.split(' ').filter(Boolean);
  const size = choice.split(' ').length;
  let best = 0;
  for (let n = Math.max(1, size - 1); n <= size + 1; n++) {
    for (let i = 0; i + n <= words.length; i++) {
      const part = words.slice(i, i + n).join(' ');
      best = Math.max(
        best,
        similarity(part, choice),
        similarity(soundForm(part), soundForm(choice)),
      );
    }
  }
  return best;
}

function closestChoice(
  forms: string[],
  choiceForms: string[],
  available: number[],
): number | undefined {
  const scored = available
    .map((i) => ({
      i,
      score: Math.max(...forms.map((f) => likeness(f, choiceForms[i] as string))),
    }))
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (!first || first.score < NEAR_ENOUGH) return undefined;
  if (second && first.score - second.score < CLEAR_LEAD) return undefined;
  return first.i;
}

// ─── True / false ─────────────────────────────────────────────────────────────

const TRUE_WORDS = new Set([
  'true',
  'yes',
  'yeah',
  'yep',
  'yup',
  'right',
  'correct',
  'affirmative',
  'صح',
  'صحيح',
  'صحيحه',
  'صحيحا',
  'نعم',
  'اجل',
  'ايوه',
  'ايوا',
  'بلي',
  'صواب',
  'اكيد',
  'طبعا',
]);

const FALSE_WORDS = new Set([
  'false',
  'no',
  'nope',
  'nah',
  'wrong',
  'incorrect',
  'untrue',
  'خطا',
  'خطاء',
  'خاطئ',
  'خاطئه',
  'غلط',
  'غلطان',
  'لا',
  'كلا',
]);

/** Words that turn the next "true" word around: "not true", "غير صحيح", "مش صح". */
const NEGATIONS = new Set(['not', 'isnt', 'aint', 'غير', 'مش', 'مو', 'ليس', 'ليست', 'ما']);

function matchBoolean(text: string): SpokenAnswer {
  const words = spokenWords(text);
  let yes = 0;
  let no = 0;
  words.forEach((word, i) => {
    const negated = NEGATIONS.has(words[i - 1] ?? '') || NEGATIONS.has(words[i - 2] ?? '');
    if (TRUE_WORDS.has(word)) {
      if (negated) no++;
      else yes++;
    } else if (FALSE_WORDS.has(word)) {
      no++;
    }
  });
  if (yes > 0 && no === 0)
    return { ok: true, answer: { kind: 'boolean', value: true }, via: 'word' };
  if (no > 0 && yes === 0) {
    return { ok: true, answer: { kind: 'boolean', value: false }, via: 'word' };
  }
  if (yes > 0 && no > 0) return { ok: false, reason: 'ambiguous' };
  // The keys: 1 is true, 2 is false.
  const position = spokenPosition(text);
  if (position?.position === 1 || position?.position === 2) {
    return {
      ok: true,
      answer: { kind: 'boolean', value: position.position === 1 },
      via: 'position',
    };
  }
  return { ok: false, reason: 'no-match' };
}

// ─── Typed ────────────────────────────────────────────────────────────────────

/** The words to send for a typed question: no "the answer is", no final full stop. */
function typedValue(text: string): string {
  return withoutPreface(text)
    .replace(/^[\s"'«“]+|[\s.!?؟،,;:"'»”]+$/gu, '')
    .slice(0, 200)
    .trim();
}
