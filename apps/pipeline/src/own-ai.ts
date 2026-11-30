import {
  type Fact,
  type Lesson,
  Question,
  QuestionIssue,
  SectionKind,
} from '@game-learning/content';
import { z } from 'zod';
import { whyField } from './draft-question.ts';
import { questionsAsText, REVIEW_SYSTEM } from './prompts.ts';

/**
 * "Use your own AI": no key. The app gives the person one prompt (their notes and the exact
 * answer format); they paste it into any AI chat they already use (ChatGPT, Gemini, Claude…) and
 * paste the answer back. The answer is checked here before anything is written: the format, that
 * every question points at a fact, that a multiple-choice answer is one of the choices.
 *
 * This file has no file system code, so the window can build the prompt and check a pasted
 * answer at once. Writing the pack is `packFromAnswer` in make-pack.ts.
 */

/** One prompt holds the notes; longer notes should be split into several packs. */
export const OWN_AI_MAX_WORDS = 3000;
export const OWN_AI_MIN_WORDS = 30;

const UNIT = 'u1';
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

export interface OwnAiPromptOptions {
  notes: string;
  language: 'ar' | 'en';
  title?: string;
  audience?: { grade?: number; ageRange?: string };
  /**
   * The notes are photos (book pages, handwriting) the person attaches in the chat. The chat
   * first writes down their text in "notes", which the app keeps as the pack's source.
   */
  photos?: boolean;
}

/** At most this many photos in one prompt (chats limit attachments, and one pack is small). */
export const OWN_AI_MAX_PHOTOS = 10;

const EXAMPLE = `{
  "title": "The water cycle",
  "facts": [
    { "lesson": 1, "text": "Water evaporates when the sun warms it." },
    { "lesson": 1, "text": "Clouds are made of tiny drops of water." }
  ],
  "lessons": [
    {
      "title": "Where rain comes from",
      "sections": [
        { "kind": "hook", "body": "Have you ever wondered where a puddle goes?", "facts": [] },
        { "kind": "explain", "title": "Up into the sky", "body": "When the sun warms water, it evaporates…", "facts": [1, 2] }
      ],
      "keyWords": [{ "term": "evaporate", "meaning": "to turn from water into vapour" }]
    }
  ],
  "questions": [
    { "type": "multiple-choice", "facts": [1], "prompt": "What makes water evaporate?", "choices": ["The sun's heat", "The wind", "The moon", "Snow"], "answer": 0, "explanation": "The sun warms the water and it rises as vapour.", "difficulty": 1, "why": { "reason": "Heat gives water the energy to turn into a gas.", "wrong": ["The sun pulls water up like a magnet.", "Water hides from the light."] } },
    { "type": "true-false", "facts": [2], "prompt": "Clouds are made of tiny drops of water.", "answer": true, "explanation": "…", "difficulty": 1 },
    { "type": "typed", "facts": [1], "prompt": "Water turning into vapour is called …?", "answers": ["evaporation"], "explanation": "…", "difficulty": 2 },
    { "type": "ordering", "facts": [1, 2], "prompt": "Put the steps in order.", "items": ["The sun warms the sea", "Vapour rises", "Clouds form"], "explanation": "…", "difficulty": 2 },
    { "type": "matching", "facts": [1, 2], "prompt": "Match each word with its meaning.", "pairs": [{ "left": "Vapour", "right": "Water as a gas" }, { "left": "Cloud", "right": "Tiny drops in the sky" }, { "left": "Rain", "right": "Drops that fall" }], "explanation": "…", "difficulty": 2 }
  ]
}`;

/** The prompt to paste into any AI chat. Instructions in English; the content in the notes' language. */
export function ownAiPrompt(options: OwnAiPromptOptions): string {
  const lang = options.language === 'ar' ? 'Arabic (Modern Standard Arabic)' : 'English';
  const who = [
    options.audience?.grade !== undefined ? `grade ${options.audience.grade}` : '',
    options.audience?.ageRange ? `age ${options.audience.ageRange}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const title = options.title?.trim() ? `Title of the pack: ${options.title.trim()}\n` : '';
  const typed = options.notes.trim();
  const source = options.photos
    ? `The notes are in the photos attached to this message (pages of a book or handwritten notes, up to ${OWN_AI_MAX_PHOTOS})${typed ? ', together with the typed notes at the end' : ''}.
First write down ALL the text of the photos exactly as it is written, in "notes" (keep the headings; describe a picture or diagram in one sentence in [brackets] when it teaches something). Then use ONLY that text${typed ? ' and the typed notes' : ''}. Do not add facts that are not in them.
If there are no photos, answer only: {"error": "no photos"}.`
    : 'Use ONLY the notes below. Do not add facts that are not in the notes.';
  const example = options.photos
    ? EXAMPLE.replace(
        '{\n  "title"',
        '{\n  "notes": "## The water cycle\\nThe sun warms the water…",\n  "title"',
      )
    : EXAMPLE;
  const notes = typed ? `\n\nThe ${options.photos ? 'typed ' : ''}notes:\n"""\n${typed}\n"""` : '';
  return `You are making a small study pack for a game that asks questions while a learner plays.
${source}

Write everything (title, facts, lessons, questions, explanations) in ${lang}.
The learner: ${who || 'a school student'}. Use short, clear, kind sentences.
${title}
What to make:
1. "facts": every piece of knowledge in the notes, one short self-contained sentence each (10 to 40 facts). "lesson" is the number (1, 2, …) of the lesson that teaches it.
2. "lessons": 1 to 4 short lessons that teach ALL the facts in a friendly way. Each section has a "kind" (one of: hook, explain, example, picture-this, remember, did-you-know, try-it, summary), a "body" (a few sentences) and "facts": the numbers of the facts it teaches (1 = the first fact in "facts").
3. "questions": 2 or 3 questions per fact, using all five types: multiple-choice (3 or 4 choices; "answer" is the position of the right choice counting from 0), true-false, typed (a short answer of 1 to 3 words; list spelling variants in "answers"), ordering ("items" in the right order, 3 to 6), matching (3 to 5 "pairs"). Each question lists the facts it tests in "facts", has a kind one-sentence "explanation", and a "difficulty" of 1, 2 or 3. In total, write about twice as many questions as facts, with at least 3 ordering and 3 matching questions when the notes allow it.

Rules for good questions:
- Exactly one right answer, and it must be in the notes.
- Wrong choices are believable but clearly wrong; no "all of the above".
- Mix the position of the right answer.
- A true-false statement is not a trick; about half are false.
- Optional "why" (add it when the notes give a real reason): "reason" says WHY the right answer is right, in one short sentence from the notes; "wrong" has 2 believable wrong reasons. The game sometimes asks "Why is that?" after a right answer. Leave "why" out for names, dates and plain definitions.

Before you answer, check your work: every fact is taught and tested, every answer is right, the JSON is valid.

Answer with ONLY the JSON, nothing before or after it, in exactly this shape:

${example}${notes}`;
}

/** Notes short enough for one prompt, and long enough to learn from. */
export function ownAiNotesFit(notes: string): 'ok' | 'too-short' | 'too-long' {
  const words = wordCount(notes);
  if (words < OWN_AI_MIN_WORDS) return 'too-short';
  return words > OWN_AI_MAX_WORDS ? 'too-long' : 'ok';
}

// ── Reading the answer ─────────────────────────────────────────────────────────

const factRefs = z.array(z.number().int().min(1)).default([]);
const base = {
  facts: factRefs,
  prompt: z.string().min(1),
  explanation: z.string().default(''),
  difficulty: z.number().int().min(1).max(3).catch(2).default(2),
  /** Optional "why" step; a broken one is dropped, never the question. */
  why: z
    .object({ reason: z.string(), wrong: z.array(z.string()) })
    .optional()
    .catch(undefined),
};
const AnswerQuestion = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('multiple-choice'),
    choices: z.array(z.string().min(1)),
    answer: z.number().int(),
  }),
  z.object({ ...base, type: z.literal('true-false'), answer: z.boolean() }),
  z.object({ ...base, type: z.literal('typed'), answers: z.array(z.string().min(1)).min(1) }),
  z.object({ ...base, type: z.literal('ordering'), items: z.array(z.string().min(1)) }),
  z.object({
    ...base,
    type: z.literal('matching'),
    pairs: z.array(z.object({ left: z.string().min(1), right: z.string().min(1) })),
  }),
]);

const OwnAiAnswer = z.object({
  title: z.string().default(''),
  /** With photos: the text the chat read from them. */
  notes: z.string().optional(),
  facts: z
    .array(z.object({ lesson: z.number().int().min(1).default(1), text: z.string().min(1) }))
    .min(1),
  lessons: z
    .array(
      z.object({
        title: z.string().min(1),
        sections: z
          .array(
            z.object({
              kind: z.string().default('explain'),
              title: z.string().optional(),
              body: z.string().min(1),
              facts: factRefs,
            }),
          )
          .min(1),
        keyWords: z.array(z.object({ term: z.string(), meaning: z.string() })).default([]),
      }),
    )
    .min(1),
  // Each question is read on its own below, so one bad question does not lose the others.
  questions: z.array(z.unknown()).min(1),
});

/** The pack read from an answer, ready to write. */
export interface OwnAiPack {
  title: string;
  /** With photos: the text the chat read from them (the pack's source). */
  notes?: string;
  facts: Fact[];
  lessons: Lesson[];
  questions: Question[];
  /** Questions left out, and why (shown to the person). */
  skipped: string[];
}

export type OwnAiProblem =
  | 'empty'
  | 'no-json'
  | 'cut-off'
  | 'bad-json'
  | 'wrong-shape'
  | 'no-photos';

export type OwnAiRead =
  | { ok: true; pack: OwnAiPack }
  | { ok: false; problem: OwnAiProblem; detail: string };

/**
 * Finds the JSON in what the AI wrote: chats often add a sentence or wrap it in code fences.
 * Also forgives the slips seen in real chat answers (see `repairJson`).
 */
export function extractJson(text: string): unknown {
  const fence = '```';
  // Some chat apps turn straight quotes into curly ones when the answer is copied.
  let body = text.replace(/[\u201c\u201d\u201e\u201f]/g, '"');
  const open = body.indexOf(fence);
  if (open >= 0) {
    const close = body.indexOf(fence, open + fence.length);
    body = close > open ? body.slice(open + fence.length, close) : body.slice(open + fence.length);
  }
  const start = body.indexOf('{');
  if (start >= 0 && isCutOff(body.slice(start))) throw new SyntaxError('cut-off');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new SyntaxError('no-json');
  const json = body.slice(start, end + 1);
  try {
    return JSON.parse(json);
  } catch {
    return JSON.parse(repairJson(json));
  }
}

/**
 * True when the JSON stops before its end (more `{` / `[` opened than closed outside strings):
 * the chat ran out of room for a long answer. The person can ask it to "continue".
 */
export function isCutOff(json: string): boolean {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
  }
  return depth > 0 || inString;
}

// ── Forgiving the shapes chats really write ────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const first = (o: Obj, ...keys: string[]) => keys.map((k) => o[k]).find((v) => v !== undefined);
const toNumber = (v: unknown) => (typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : v);

const TYPE_ALIASES: Record<string, string> = {
  multiplechoice: 'multiple-choice',
  mcq: 'multiple-choice',
  choice: 'multiple-choice',
  truefalse: 'true-false',
  tf: 'true-false',
  boolean: 'true-false',
  typed: 'typed',
  shortanswer: 'typed',
  short: 'typed',
  fillin: 'typed',
  fillintheblank: 'typed',
  fillintheblanks: 'typed',
  open: 'typed',
  text: 'typed',
  ordering: 'ordering',
  order: 'ordering',
  sequence: 'ordering',
  sort: 'ordering',
  matching: 'matching',
  match: 'matching',
  pairs: 'matching',
};

/** "multiple_choice", "Multiple Choice", "MCQ", "true/false" → the format's names. */
function questionType(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const plain = v.trim().toLowerCase();
  return TYPE_ALIASES[plain.replace(/[\s_/-]+/g, '')] ?? plain;
}

const TRUE = new Set(['true', 'yes', 'correct', 'right', 'صح', 'صحيح', 'نعم']);
const FALSE = new Set(['false', 'no', 'incorrect', 'wrong', 'خطأ', 'خاطئ', 'خطا', 'لا']);

/** A fact list as numbers: [1, 2], "1, 2", 1, ["1"] → [1, 2] / [1]. */
function factNumbers(v: unknown): number[] | undefined {
  if (v === undefined || v === null) return undefined;
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\s,]+/) : [v];
  return list.map(toNumber).filter((n): n is number => typeof n === 'number');
}

/** The right choice as an index: 1 → 1, "2" → 2, "B" → 1, "B) The sun", "The sun" → its index. */
function choiceIndex(answer: unknown, choices: string[]): unknown {
  if (typeof answer !== 'string') return answer;
  const text = answer.trim();
  if (/^\d+$/.test(text)) return Number(text);
  const byText = choices.findIndex((c) => c.trim().toLowerCase() === text.toLowerCase());
  if (byText >= 0) return byText;
  const letter = /^\(?([a-fA-F])(?:[).:]|$)/.exec(text)?.[1];
  if (letter && (text.length === 1 || /^\(?[a-fA-F][).:]/.test(text))) {
    return letter.toLowerCase().charCodeAt(0) - 97;
  }
  return answer;
}

/** Pairs as [{left, right}] from {"Vapour": "Water as a gas"} or [["Vapour", "Water as a gas"]]. */
function matchingPairs(v: unknown): unknown {
  if (isObj(v)) return Object.entries(v).map(([left, right]) => ({ left, right: String(right) }));
  if (!Array.isArray(v)) return v;
  return v.map((p) =>
    Array.isArray(p) && p.length >= 2
      ? { left: String(p[0]), right: String(p[1]) }
      : isObj(p)
        ? { left: first(p, 'left', 'term', 'a'), right: first(p, 'right', 'meaning', 'b') }
        : p,
  );
}

/** One question as the format wants it, from the shapes chats really write. */
function normalizeQuestion(raw: unknown): unknown {
  if (!isObj(raw)) return raw;
  const q: Obj = { ...raw };
  q.type = questionType(first(raw, 'type', 'kind', 'questionType'));
  q.prompt = first(raw, 'prompt', 'question', 'text', 'q');
  const facts = factNumbers(first(raw, 'facts', 'fact', 'factIds', 'fact_ids'));
  if (facts !== undefined) q.facts = facts;
  if (typeof raw.difficulty === 'string') q.difficulty = toNumber(raw.difficulty);
  if (q.explanation !== undefined && typeof q.explanation !== 'string') delete q.explanation;
  const answer = first(raw, 'answer', 'answerIndex', 'correct', 'correctAnswer', 'correct_answer');
  if (q.type === 'multiple-choice') {
    const choices = first(raw, 'choices', 'options');
    if (Array.isArray(choices)) q.choices = choices.map((c) => String(c));
    q.answer = choiceIndex(answer, Array.isArray(q.choices) ? (q.choices as string[]) : []);
  } else if (q.type === 'true-false') {
    const word = typeof answer === 'string' ? answer.trim().toLowerCase() : undefined;
    q.answer =
      word === undefined ? answer : TRUE.has(word) ? true : FALSE.has(word) ? false : answer;
  } else if (q.type === 'typed') {
    const answers = first(raw, 'answers', 'acceptedAnswers', 'accepted');
    q.answers = Array.isArray(answers)
      ? answers.map(String)
      : typeof answer === 'string' || typeof answer === 'number'
        ? [String(answer)]
        : answers;
  } else if (q.type === 'ordering') {
    q.items = first(raw, 'items', 'order', 'steps', 'sequence', 'answer');
  } else if (q.type === 'matching') {
    q.pairs = matchingPairs(first(raw, 'pairs', 'matches', 'answer'));
  }
  return q;
}

/** A section as the format wants it (a plain string becomes an "explain" section). */
function normalizeSection(s: unknown): unknown {
  if (typeof s === 'string') return { kind: 'explain', body: s, facts: [] };
  if (!isObj(s)) return s;
  return { ...s, body: first(s, 'body', 'text', 'content'), facts: factNumbers(s.facts) ?? [] };
}

/**
 * The whole answer as the format wants it: facts as plain sentences, no lessons (one lesson that
 * teaches every fact is made), a fact's lesson as a string, and the other names chats use
 * ("statement", "question", "options"…). It only fills gaps; the checks below stay strict.
 */
export function normalizeAnswer(raw: unknown): unknown {
  if (!isObj(raw)) return raw;
  const out: Obj = { ...raw };
  const facts = first(raw, 'facts', 'Facts');
  if (Array.isArray(facts)) {
    out.facts = facts.map((f) =>
      typeof f === 'string'
        ? { lesson: 1, text: f }
        : isObj(f)
          ? { ...f, lesson: toNumber(f.lesson ?? 1), text: first(f, 'text', 'fact', 'statement') }
          : f,
    );
  }
  const lessons = first(raw, 'lessons', 'Lessons');
  if (Array.isArray(lessons) && lessons.length > 0) {
    out.lessons = lessons.map((l) => {
      if (!isObj(l)) return l;
      const sections = Array.isArray(l.sections)
        ? l.sections.map(normalizeSection)
        : [normalizeSection(String(first(l, 'body', 'text', 'content') ?? l.title ?? '…'))];
      return { ...l, title: first(l, 'title', 'name') ?? '…', sections };
    });
  } else if (Array.isArray(out.facts) && out.facts.length > 0) {
    // No lessons: one short lesson made of the facts themselves.
    const list = out.facts as Obj[];
    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title : '…';
    const body = list.map((f) => String(f.text ?? '')).join(' ');
    out.lessons = [
      { title, sections: [{ kind: 'explain', body, facts: list.map((_, i) => i + 1) }] },
    ];
    out.facts = list.map((f) => ({ ...f, lesson: 1 }));
  }
  const questions = first(raw, 'questions', 'Questions');
  if (Array.isArray(questions)) out.questions = questions.map(normalizeQuestion);
  return out;
}

/**
 * Small slips real chats make in long JSON (used only when the JSON does not parse): a trailing
 * comma, and a key whose opening quote is missing or mistyped (Gemini once wrote `.prompt":`
 * instead of `"prompt":` in 2 of 7 test runs).
 */
export function repairJson(json: string): string {
  return json
    .replace(/,(\s*[}\]])/g, '$1')
    .replace(/([{,]\s*)[^"\s{}[\],:A-Za-z]?([A-Za-z]+)"(\s*:)/g, '$1"$2"$3');
}

const describe = (issue: z.core.$ZodIssue | undefined, what: string) =>
  issue ? `${issue.path.join('.') || what}: ${issue.message}` : what;

/** Reads a pasted answer into a pack, or says what is wrong with it. */
export function readOwnAiAnswer(text: string, language: 'ar' | 'en'): OwnAiRead {
  if (!text.trim()) return { ok: false, problem: 'empty', detail: '' };
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch (error) {
    const message = error instanceof SyntaxError ? error.message : '';
    if (message === 'no-json' || message === 'cut-off') {
      return { ok: false, problem: message, detail: '' };
    }
    return {
      ok: false,
      problem: 'bad-json',
      detail: String((error as Error).message).slice(0, 160),
    };
  }
  // The chat got the photos prompt without photos (it was told to say so).
  if (typeof raw === 'object' && raw !== null && 'error' in raw && !('facts' in raw)) {
    return { ok: false, problem: 'no-photos', detail: '' };
  }
  const parsed = OwnAiAnswer.safeParse(normalizeAnswer(raw));
  if (!parsed.success) {
    return {
      ok: false,
      problem: 'wrong-shape',
      detail: describe(parsed.error.issues[0], 'answer'),
    };
  }
  const answer = parsed.data;
  const lessonCount = answer.lessons.length;
  const lessonId = (n: number) => `${UNIT}-l${Math.min(Math.max(n, 1), lessonCount)}`;

  // Facts get ids per lesson (u1-l1-f01, …); the answer numbers them 1, 2, … overall.
  const perLesson = new Map<string, number>();
  const facts: Fact[] = answer.facts.map((f) => {
    const lesson = lessonId(f.lesson);
    const n = (perLesson.get(lesson) ?? 0) + 1;
    perLesson.set(lesson, n);
    return {
      id: `${lesson}-f${String(n).padStart(2, '0')}`,
      unitId: UNIT,
      lessonId: lesson,
      statement: f.text.trim(),
      kind: 'fact',
      pages: [],
      importance: 'core',
    };
  });
  const ids = (refs: number[]) => [
    ...new Set(refs.map((n) => facts[n - 1]?.id).filter((id): id is string => id !== undefined)),
  ];

  const kinds = new Set<string>(SectionKind.options);
  const lessons: Lesson[] = answer.lessons.map((l, i) => ({
    id: `${UNIT}-l${i + 1}`,
    unitId: UNIT,
    sourceLessonId: `${UNIT}-l${i + 1}`,
    title: l.title.trim(),
    sections: l.sections.map((s) => ({
      kind: (kinds.has(s.kind) ? s.kind : 'explain') as Lesson['sections'][number]['kind'],
      ...(s.title?.trim() ? { title: s.title.trim() } : {}),
      body: s.body.trim(),
      factIds: ids(s.facts),
    })),
    keyWords: l.keyWords.filter((k) => k.term.trim() && k.meaning.trim()),
  }));

  const skipped: string[] = [];
  const questions: Question[] = [];
  const counters = new Map<string, number>();
  answer.questions.forEach((rawQuestion, index) => {
    const label = `#${index + 1}`;
    const q = AnswerQuestion.safeParse(rawQuestion);
    if (!q.success) {
      skipped.push(`${label} ${describe(q.error.issues[0], 'question')}`);
      return;
    }
    const d = q.data;
    const factIds = ids(d.facts);
    if (factIds.length === 0) {
      skipped.push(`${label}: it does not say which fact it tests`);
      return;
    }
    if (d.type === 'multiple-choice' && (d.answer < 0 || d.answer >= d.choices.length)) {
      skipped.push(`${label}: the right answer is not one of the choices`);
      return;
    }
    const lesson = facts.find((f) => f.id === factIds[0])?.lessonId ?? `${UNIT}-l1`;
    const n = (counters.get(lesson) ?? 0) + 1;
    const common = {
      id: `${lesson}-q${String(n).padStart(2, '0')}`,
      factIds,
      prompt: d.prompt.trim(),
      explanation: d.explanation.trim(),
      difficulty: d.difficulty,
      ...whyField(d.why?.reason, d.why?.wrong),
    };
    const candidate =
      d.type === 'multiple-choice'
        ? { ...common, type: d.type, choices: d.choices, answerIndex: d.answer }
        : d.type === 'true-false'
          ? { ...common, type: d.type, answer: d.answer }
          : d.type === 'typed'
            ? { ...common, type: d.type, answers: d.answers }
            : d.type === 'ordering'
              ? { ...common, type: d.type, items: d.items }
              : { ...common, type: d.type, pairs: d.pairs };
    const valid = Question.safeParse(candidate);
    if (!valid.success) {
      skipped.push(`${label} ${describe(valid.error.issues[0], d.type)}`);
      return;
    }
    counters.set(lesson, n);
    questions.push(valid.data);
  });

  return {
    ok: true,
    pack: {
      title: answer.title.trim() || (language === 'ar' ? 'ملاحظاتي' : 'My notes'),
      ...(answer.notes?.trim() ? { notes: answer.notes.trim() } : {}),
      facts,
      lessons,
      questions,
      skipped,
    },
  };
}

// ── A second opinion ───────────────────────────────────────────────────────────

/**
 * The review prompt for a second AI chat (better a different one than the one that wrote the
 * questions): the pipeline's own review rules, the notes, and the questions with their answer
 * keys. Its answer lists the problems by question id; serious ones are taken out of the pack.
 */
export function ownAiReviewPrompt(notes: string, questions: Question[]): string {
  return `${REVIEW_SYSTEM}
Check against the notes below (they are the only source of truth).

Answer with ONLY the JSON, nothing before or after it, in exactly this shape:
{ "issues": [ { "questionId": "u1-l1-q03", "kind": "wrong-answer", "problem": "…", "severity": "high" } ] }
("kind" is one of: wrong-answer, several-right, not-answerable, confusing; "severity" is high or low.)

## Notes
"""
${notes.trim()}
"""

## Questions
${questionsAsText(questions)}`;
}

export type OwnAiReviewRead =
  | { ok: true; issues: QuestionIssue[] }
  | { ok: false; problem: OwnAiProblem; detail: string };

/** Reads the second opinion; issues about questions that are not in the pack are dropped. */
export function readOwnAiReview(text: string, questions: Question[]): OwnAiReviewRead {
  if (!text.trim()) return { ok: false, problem: 'empty', detail: '' };
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch (error) {
    const noJson = error instanceof SyntaxError && error.message === 'no-json';
    return noJson
      ? { ok: false, problem: 'no-json', detail: '' }
      : { ok: false, problem: 'bad-json', detail: String((error as Error).message).slice(0, 160) };
  }
  const list = z.object({ issues: z.array(z.unknown()) }).safeParse(raw);
  if (!list.success) {
    return { ok: false, problem: 'wrong-shape', detail: describe(list.error.issues[0], 'issues') };
  }
  const known = new Set(questions.map((q) => q.id));
  const issues = list.data.issues.flatMap((item) => {
    const issue = QuestionIssue.safeParse(item);
    return issue.success && known.has(issue.data.questionId) ? [issue.data] : [];
  });
  return { ok: true, issues };
}
