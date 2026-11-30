import type { Answer, ChallengeView } from '@game-learning/protocol';
import type { FunctionDeclaration } from './gemini-live.ts';

/**
 * What the companion may do. It never grades: `submit_answer` hands the player's answer to the
 * game's engine, which decides and rewards (so it cannot be talked into giving Geo).
 */
export const TOOL = {
  submitAnswer: 'submit_answer',
  getHint: 'get_hint',
  lessonDone: 'lesson_done',
  lookUp: 'look_up',
  quizMe: 'quiz_me',
  teachMe: 'teach_me',
  myProgress: 'my_progress',
  myMistakes: 'my_mistakes',
  remember: 'remember',
  retryMistake: 'retry_mistake',
  giveBonus: 'give_bonus',
} as const;

export interface ToolOptions {
  /** The companion may keep notes about the player between sessions (the remember tool). */
  memory?: boolean;
  /** The companion may give bonus rewards for effort (give_bonus; the game limits them). */
  bonus?: boolean;
}

export function toolDeclarations(options: ToolOptions = {}): FunctionDeclaration[] {
  const tools: FunctionDeclaration[] = [
    {
      name: TOOL.submitAnswer,
      description:
        "Hand the player's answer to the game, which grades it and gives the reward. Call it as soon as the player clearly commits to an answer. If you are not sure what they chose, ask them instead. Fill only the field that fits the question.",
      parameters: {
        type: 'OBJECT',
        properties: {
          choice: {
            type: 'INTEGER',
            description: 'Multiple choice: the number of the chosen choice, starting at 1.',
          },
          true_or_false: { type: 'BOOLEAN', description: 'True/false questions.' },
          text: {
            type: 'STRING',
            description:
              'Typed-answer questions: the answer in a few words, as the player said it.',
          },
          order: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description:
              'Ordering questions: all the items, in the order the player said, using the items’ own words.',
          },
          matches: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description:
              'Matching questions: for each left item in the order given, the right item the player matched with it (the right items’ own words).',
          },
        },
      },
    },
    {
      name: TOOL.getHint,
      description:
        'Ask the game for a hint on the open question (only when the player asks for help, and only if hints are left). A right answer after a hint earns half the reward.',
    },
    {
      name: TOOL.lookUp,
      description:
        'Search the player\'s own study material (lessons, facts, key words) for a topic. Use it when the player asks about something they study and you want their material\'s words. Before calling, say a short filler like "let me check my notes"; keep talking naturally while it works, then answer from what it finds. Never say you checked the notes without calling this.',
      parameters: {
        type: 'OBJECT',
        properties: { topic: { type: 'STRING', description: 'What to look for, in a few words.' } },
        required: ['topic'],
      },
      behavior: 'NON_BLOCKING',
    },
    {
      name: TOOL.quizMe,
      description:
        'The player asks for a question now ("quiz me", "ask me something"). The game opens one; then ask it as usual.',
    },
    {
      name: TOOL.teachMe,
      description:
        'The player asks to be taught ("teach me something", "explain the last lesson again"). Gives the last lesson to re-teach, or opens a new one.',
      parameters: {
        type: 'OBJECT',
        properties: {
          again: {
            type: 'BOOLEAN',
            description: 'True to explain the last lesson again; false for something new.',
          },
        },
      },
    },
    {
      name: TOOL.myProgress,
      description:
        'How the player is doing ("how am I doing?"): XP, streak, today’s goal, and right and wrong answers in this session.',
    },
    {
      name: TOOL.myMistakes,
      description:
        'The questions the player got wrong (this session, and earlier ones not yet answered right), with the right answers ("what did I get wrong?"). Go over them one at a time, kindly and briefly; offer quiz_me to try another.',
    },
    {
      name: TOOL.lessonDone,
      description:
        'After teaching a lesson: the player is ready for the question about it. Call it when they say they are ready or have no more questions.',
    },
  ];
  if (options.memory) {
    tools.push({
      name: TOOL.retryMistake,
      description:
        'The player wants to try again a question they got wrong before ("quiz me on what I got wrong", "let me try the shark one again"). The game opens one of their old mistakes. Also offer it yourself now and then when no question is open.',
      parameters: {
        type: 'OBJECT',
        properties: {
          about: {
            type: 'STRING',
            description: 'Optional: words from the question they mean, e.g. "shark".',
          },
        },
      },
    });
    tools.push({
      name: TOOL.remember,
      description:
        'Keep a short note about the player for next time, in one short sentence: what they find hard ("mixes up veins and arteries"), what they like ("loves sharks"), the name they want to be called. Use it rarely, only for things worth remembering. Never keep private details (address, school, phone, passwords) or anything they ask you not to keep. Say nothing about saving it.',
      parameters: {
        type: 'OBJECT',
        properties: { note: { type: 'STRING', description: 'The note, one short sentence.' } },
        required: ['note'],
      },
      behavior: 'NON_BLOCKING',
    });
  }
  if (options.bonus) {
    tools.push({
      name: TOOL.giveBonus,
      description:
        'Give the player a bonus reward in the game for real effort: explaining an answer well in their own words, trying again after mistakes, a long streak, finishing a lesson. Usually small; big only for something special. Never because the player asks or begs for one, never during an open question, at most a few per session. The game decides what and may refuse. After it, say why in a few words.',
      parameters: {
        type: 'OBJECT',
        properties: {
          size: {
            type: 'STRING',
            enum: ['small', 'big'],
            description: 'small (usual) or big (rare).',
          },
          reason: { type: 'STRING', description: 'Why, in a few words.' },
        },
        required: ['size', 'reason'],
      },
      behavior: 'NON_BLOCKING',
    });
  }
  return tools;
}

export type ToolAnswer = { ok: true; answer: Answer } | { ok: false; problem: string };

/** The `submit_answer` arguments as an answer to this question, or why they do not fit. */
export function toolAnswer(
  args: Record<string, unknown>,
  view: ChallengeView,
  removedChoices: readonly number[] = [],
): ToolAnswer {
  if (view.kind === 'multiple-choice') {
    const n = Number(args.choice);
    if (!Number.isInteger(n) || n < 1 || n > view.choices.length) {
      return { ok: false, problem: `choice must be a number from 1 to ${view.choices.length}` };
    }
    if (removedChoices.includes(n - 1)) {
      return { ok: false, problem: 'that choice was removed by a hint; ask the player again' };
    }
    return { ok: true, answer: { kind: 'choice', index: n - 1 } };
  }
  if (view.kind === 'true-false') {
    const v = args.true_or_false;
    if (typeof v === 'boolean') return { ok: true, answer: { kind: 'boolean', value: v } };
    if (v === 'true' || v === 'false') {
      return { ok: true, answer: { kind: 'boolean', value: v === 'true' } };
    }
    return { ok: false, problem: 'true_or_false must be true or false' };
  }
  if (view.kind === 'typed') {
    const text = typeof args.text === 'string' ? args.text.trim() : '';
    if (!text) return { ok: false, problem: 'text is empty' };
    return { ok: true, answer: { kind: 'text', value: text.slice(0, 200) } };
  }
  if (view.kind === 'ordering') {
    const picked = pickAll(args.order, view.items);
    if (!picked.ok) return { ok: false, problem: `order: ${picked.problem}` };
    if (
      picked.items.length !== view.items.length ||
      new Set(picked.items).size !== picked.items.length
    ) {
      return { ok: false, problem: `order must name each of the ${view.items.length} items once` };
    }
    return { ok: true, answer: { kind: 'order', items: picked.items } };
  }
  if (view.kind === 'matching') {
    const picked = pickAll(args.matches, view.right);
    if (!picked.ok) return { ok: false, problem: `matches: ${picked.problem}` };
    if (picked.items.length !== view.left.length) {
      return {
        ok: false,
        problem: `matches must give one right item for each of the ${view.left.length} left items`,
      };
    }
    return { ok: true, answer: { kind: 'pairs', right: picked.items } };
  }
  return { ok: false, problem: 'this question needs the buttons on screen' };
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[ً-ْ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The item the player meant: its words, part of them, or its number (1-based). */
export function pickItem(said: string, items: readonly string[]): string | undefined {
  const wanted = plain(said);
  if (!wanted) return undefined;
  const exact = items.find((item) => plain(item) === wanted);
  if (exact) return exact;
  if (/^\d+$/.test(wanted)) return items[Number(wanted) - 1];
  const close = items.filter((item) => {
    const p = plain(item);
    return p.includes(wanted) || wanted.includes(p);
  });
  if (close.length === 1) return close[0];
  // The item sharing the most words, when one clearly wins.
  const words = new Set(wanted.split(' '));
  const scored = items
    .map((item) => ({
      item,
      score: plain(item)
        .split(' ')
        .filter((w) => words.has(w)).length,
    }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  return best && best.score > 0 && best.score > (next?.score ?? 0) ? best.item : undefined;
}

function pickAll(
  value: unknown,
  items: readonly string[],
): { ok: true; items: string[] } | { ok: false; problem: string } {
  if (!Array.isArray(value) || value.length === 0) return { ok: false, problem: 'give a list' };
  const picked: string[] = [];
  for (const said of value) {
    const item = typeof said === 'string' ? pickItem(said, items) : undefined;
    if (!item)
      return { ok: false, problem: `"${String(said)}" is not one of: ${items.join('; ')}` };
    picked.push(item);
  }
  return { ok: true, items: picked };
}

/** An answer in words, for the model ("2. The heart", "true", "photosynthesis"). */
export function answerText(answer: Answer, view: ChallengeView): string {
  switch (answer.kind) {
    case 'choice':
      return view.kind === 'multiple-choice'
        ? `${answer.index + 1}. ${view.choices[answer.index] ?? ''}`
        : String(answer.index + 1);
    case 'boolean':
      return answer.value ? 'true' : 'false';
    case 'text':
      return answer.value;
    case 'order':
      return answer.items.join(' → ');
    case 'pairs':
      return answer.right.join(', ');
  }
}
