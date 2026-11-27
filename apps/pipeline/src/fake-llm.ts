import type { GenerateJsonRequest, GenerateRequest, LlmProvider } from '@game-learning/providers';
import { PLAN_SYSTEM } from './make-pack.ts';
import {
  FACTS_SYSTEM,
  QUESTIONS_SYSTEM,
  READ_SYSTEM,
  REVIEW_SYSTEM,
  REWORK_SYSTEM,
  VERIFY_SYSTEM,
} from './prompts.ts';

/**
 * A stand-in for the AI, for tests and for the desktop app's end-to-end test (GL_FAKE_LLM=1), so
 * they need no key and no internet. It knows each pipeline step by its system prompt and builds
 * a small, valid answer from the text it is given: every sentence of the notes becomes a fact,
 * each fact gets a true/false and a multiple-choice question. Nothing here is real teaching.
 */
export interface FakeLlmOptions {
  /** Wait this long before each answer (to see progress on screen). */
  delayMs?: number;
  /** Issues the review step reports, by question id (default: none). */
  reviewIssues?: (questionIds: string[]) => unknown[];
  /** Throw this error instead of answering the step with this system prompt. */
  failOn?: { system: string; error: Error };
}

export class FakeLlm implements LlmProvider {
  readonly id = 'fake';
  lastModel: string | undefined;
  /** How many calls each step got (by its system prompt's first words). */
  readonly calls: string[] = [];
  readonly #options: FakeLlmOptions;

  constructor(options: FakeLlmOptions = {}) {
    this.#options = options;
  }

  async generateText(req: GenerateRequest): Promise<string> {
    return JSON.stringify(await this.#answer(req));
  }

  async generateJson<T>(req: GenerateJsonRequest<T>): Promise<T> {
    return req.schema.parse(await this.#answer(req));
  }

  async #answer(req: GenerateRequest): Promise<unknown> {
    const system = req.system ?? '';
    this.calls.push(system.split('\n')[0]?.slice(0, 40) ?? '');
    if (this.#options.delayMs) await new Promise((r) => setTimeout(r, this.#options.delayMs));
    if (this.#options.failOn && this.#options.failOn.system === system) {
      throw this.#options.failOn.error;
    }
    this.lastModel = 'fake-model';
    const text = req.parts.map((p) => ('text' in p ? p.text : '')).join('\n');
    if (system === READ_SYSTEM) return readAnswer(text);
    if (system === PLAN_SYSTEM) return planAnswer(text);
    if (system === FACTS_SYSTEM) return factsAnswer(text);
    if (system === REWORK_SYSTEM) return reworkAnswer(text);
    if (system === VERIFY_SYSTEM) return { issues: [] };
    if (system === QUESTIONS_SYSTEM) return questionsAnswer(text);
    if (system === REVIEW_SYSTEM) {
      const ids = [...text.matchAll(/^- (\S+) \[facts:/gm)].map((m) => m[1] as string);
      return { issues: this.#options.reviewIssues?.(ids) ?? [] };
    }
    throw new Error(`FakeLlm: unknown step (${system.slice(0, 60)})`);
  }
}

const isArabic = (text: string) => /[؀-ۿ]/.test(text);

function readAnswer(text: string) {
  const numbers = /printed pages ([\d, ]+) of/.exec(text)?.[1]?.split(',').map(Number) ?? [];
  return {
    pages: numbers.map((page) => ({
      page,
      text: `## Page ${page}\nThe fake reader saw page ${page}. Plants need water to grow. The Sun gives light and warmth. Bees carry pollen from flower to flower.`,
      figures: [],
    })),
  };
}

function planAnswer(text: string) {
  const blocks = text.split(/^### Lesson \d+$/m).slice(1);
  const arabic = isArabic(text);
  return {
    title: arabic ? 'حزمة تجريبية' : 'Test pack',
    subject: arabic ? 'ملاحظات' : 'notes',
    lessons: blocks.map((block, i) => {
      // The spaces and the title cannot overlap, so this stays fast on any input (CodeQL).
      const heading = /^#{1,3}[ \t]+([^ \t].*)$/m.exec(block)?.[1]?.trim();
      return heading ?? `${arabic ? 'الدرس' : 'Lesson'} ${i + 1}`;
    }),
  };
}

/** Sentences of the pages: each one is a "fact". */
function factsAnswer(text: string) {
  const facts: { statement: string; kind: 'fact'; pages: number[]; importance: string }[] = [];
  for (const block of text.split(/^### Page /m).slice(1)) {
    const page = Number.parseInt(block, 10);
    const body = block.split('\n').slice(1).join('\n');
    for (const sentence of sentences(body)) {
      facts.push({
        statement: sentence,
        kind: 'fact',
        pages: [page],
        importance: facts.length % 2 === 0 ? 'core' : 'supporting',
      });
    }
  }
  return { facts: facts.slice(0, 12) };
}

function sentences(text: string): string[] {
  return text
    .replace(/^#+ .*$/gm, '')
    .split(/(?<=[.!?؟])\s+|\n+/)
    .map((s) => s.replace(/^[-*\d.)\s]+/, '').trim())
    .filter((s) => s.split(/\s+/).length >= 3);
}

/** "- u1-l1-f01 [core, fact, p.1]: The Sun is a star." */
function parseFacts(text: string): { id: string; statement: string }[] {
  return [...text.matchAll(/^- (\S+) \[[^\]]*\]: (.+)$/gm)].map((m) => ({
    id: m[1] as string,
    statement: m[2] as string,
  }));
}

function reworkAnswer(text: string) {
  const facts = parseFacts(text);
  const title = /^Lesson: (.+)$/m.exec(text)?.[1] ?? 'Lesson';
  const arabic = isArabic(text);
  return {
    title,
    sections: [
      {
        kind: 'hook',
        title: arabic ? 'هل تعرف؟' : 'Did you ever wonder?',
        body: arabic ? 'لنتعلّم معًا شيئًا جديدًا.' : 'Let us learn something new together.',
        factIds: [],
      },
      ...facts.map((f) => ({ kind: 'explain', body: f.statement, factIds: [f.id] })),
      {
        kind: 'summary',
        body: facts.map((f) => `- ${f.statement}`).join('\n'),
        factIds: facts.map((f) => f.id),
      },
    ],
    keyWords: [],
  };
}

function questionsAnswer(text: string) {
  const facts = parseFacts(text);
  const arabic = isArabic(text);
  const none = arabic
    ? ['لم يرد هذا في الملاحظات', 'لا شيء مما سبق صحيح']
    : ['This is not in the notes', 'The notes say the opposite'];
  const questions: Record<string, unknown>[] = facts.flatMap((f) => [
    {
      type: 'true-false',
      factIds: [f.id],
      prompt: f.statement,
      choices: [],
      answerIndex: -1,
      trueFalseAnswer: true,
      accepted: [],
      items: [],
      pairs: [],
      explanation: f.statement,
      difficulty: 1,
    },
    {
      type: 'multiple-choice',
      factIds: [f.id],
      prompt: arabic ? 'أيّ جملة جاءت في ملاحظاتك؟' : 'Which sentence is in your notes?',
      choices: [f.statement, ...none],
      answerIndex: 0,
      trueFalseAnswer: false,
      accepted: [],
      items: [],
      pairs: [],
      explanation: f.statement,
      difficulty: 1,
    },
  ]);
  const first = facts.slice(0, 3);
  if (first.length === 3 && new Set(first.map((f) => f.statement)).size === 3) {
    questions.push({
      type: 'ordering',
      factIds: first.map((f) => f.id),
      prompt: arabic
        ? 'رتّب هذه الجمل كما جاءت في ملاحظاتك.'
        : 'Put these in the order of your notes.',
      choices: [],
      answerIndex: -1,
      trueFalseAnswer: false,
      accepted: [],
      items: first.map((f) => f.statement),
      pairs: [],
      explanation: first.map((f) => f.statement).join(' → '),
      difficulty: 2,
    });
  }
  return { questions };
}
