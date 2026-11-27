/**
 * A line-by-line TypeScript copy of mods/game_learning/logic.lua, so its behaviour can be
 * unit-tested without Luanti or a Lua interpreter. Change both files together; logic.test.ts
 * checks that every function and the question kinds exist in both.
 *
 * Lua tables become objects/arrays, Lua's 1-based loops are kept (i starts at 1) so the field
 * names (gl_choice_1, gl_order_1…) read the same.
 */

type Fields = Record<string, string | undefined>;
export interface View {
  kind: string;
  prompt?: string;
  choices?: string[];
  items?: string[];
  left?: string[];
  right?: string[];
}
export interface Challenge {
  id?: string;
  reason?: string;
  timeLimitSeconds?: number;
  view?: View;
}
export type Answer =
  | { kind: 'choice'; index: number }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'text'; value: string }
  | { kind: 'order'; items: string[] }
  | { kind: 'pairs'; right: string[] };
export type Action = { type: 'answer'; answer: Answer } | { type: 'dismiss' } | undefined;

export const QUESTION_KINDS = ['multiple-choice', 'true-false', 'typed', 'ordering', 'matching'];
export const MAX_TEXT = 200;

// biome-ignore lint/suspicious/noShadowRestrictedNames: the same name as M.escape in logic.lua
export function escape(text: unknown): string {
  return String(text ?? '')
    .replaceAll('\\', '\\\\')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
}

export function plain(markdown: unknown): string {
  return String(markdown ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('**', '')
    .replaceAll('__', '')
    .replaceAll('`', '')
    .replace(/\n#+\s*/g, '\n')
    .replace(/^#+\s*/, '');
}

const trim = (s: unknown) => String(s ?? '').trim();

/** At most `max` bytes (UTF-8), cut between characters. */
export function cut(text: string, max: number): string {
  let out = '';
  let size = 0;
  for (const char of text) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > max) break;
    out += char;
    size += bytes;
  }
  return out;
}

const TITLES: Record<string, string> = {
  'player.died': 'You fell! Answer to recover.',
  'player.rested': 'A quiet moment: a question.',
  'area.entered': 'New place, new question.',
  'play.started': 'Warm-up question.',
};

export function title(challenge: Challenge): string {
  let t = TITLES[challenge.reason ?? ''] ?? 'A question for you.';
  if (typeof challenge.timeLimitSeconds === 'number') {
    t += ` (${Math.floor(challenge.timeLimitSeconds)} s)`;
  }
  return t;
}

const WIDTH = 12;

function header(height: number, titleText: string, prompt: string): string {
  return (
    'formspec_version[4]' +
    `size[${WIDTH},${height}]` +
    `label[0.5,0.6;${escape(titleText)}]` +
    `textarea[0.5,1;${WIDTH - 1},2.4;;;${escape(prompt)}]`
  );
}

function dropdown(
  x: number,
  y: number,
  w: number,
  name: string,
  items: string[],
  selected: number,
) {
  return `dropdown[${x},${y};${w},0.8;${name};${items.map(escape).join(',')};${selected};true]`;
}

export function questionFormspec(challenge: Challenge): string | undefined {
  const view = challenge.view ?? { kind: '' };
  let y = 3.6;
  const parts: string[] = [];
  if (view.kind === 'multiple-choice') {
    (view.choices ?? []).forEach((choice, index) => {
      const i = index + 1;
      parts.push(`button[0.5,${y};${WIDTH - 1},0.8;gl_choice_${i};${escape(`${i}. ${choice}`)}]`);
      y += 1;
    });
  } else if (view.kind === 'true-false') {
    parts.push(`button[0.5,${y};5.3,0.8;gl_true;True]`);
    parts.push(`button[6.2,${y};5.3,0.8;gl_false;False]`);
    y += 1;
  } else if (view.kind === 'typed') {
    parts.push(`field[0.5,${y + 0.4};8,0.8;gl_text;Your answer;]`);
    parts.push('field_close_on_enter[gl_text;false]');
    parts.push(`button[8.8,${y + 0.4};2.7,0.8;gl_submit;Answer]`);
    y += 1.4;
  } else if (view.kind === 'ordering') {
    const items = view.items ?? [];
    for (let i = 1; i <= items.length; i++) {
      parts.push(`label[0.5,${y + 0.4};${i}.]`);
      parts.push(dropdown(1.2, y, WIDTH - 1.7, `gl_order_${i}`, items, i));
      y += 1;
    }
    parts.push(`button[8.8,${y};2.7,0.8;gl_submit;Answer]`);
    y += 1;
  } else if (view.kind === 'matching') {
    (view.left ?? []).forEach((left, index) => {
      const i = index + 1;
      parts.push(`label[0.5,${y + 0.4};${escape(left)}]`);
      parts.push(dropdown(6, y, WIDTH - 6.5, `gl_pair_${i}`, view.right ?? [], i));
      y += 1;
    });
    parts.push(`button[8.8,${y};2.7,0.8;gl_submit;Answer]`);
    y += 1;
  } else {
    return undefined;
  }
  parts.push(`button_exit[0.5,${y + 0.2};3,0.8;gl_later;Later]`);
  return header(y + 1.4, title(challenge), view.prompt ?? '') + parts.join('');
}

function picked(value: string | undefined, items: string[]): string | undefined {
  const index = Number(value);
  if (
    value !== undefined &&
    value !== '' &&
    Number.isFinite(index) &&
    items[index - 1] !== undefined
  ) {
    return items[index - 1];
  }
  return items.find((item) => item === value);
}

export function parseAnswer(challenge: Challenge, fields: Fields): Action {
  const view = challenge.view ?? { kind: '' };
  if (view.kind === 'multiple-choice') {
    for (let i = 1; i <= (view.choices ?? []).length; i++) {
      if (fields[`gl_choice_${i}`] !== undefined) {
        return { type: 'answer', answer: { kind: 'choice', index: i - 1 } };
      }
    }
  } else if (view.kind === 'true-false') {
    if (fields.gl_true !== undefined)
      return { type: 'answer', answer: { kind: 'boolean', value: true } };
    if (fields.gl_false !== undefined) {
      return { type: 'answer', answer: { kind: 'boolean', value: false } };
    }
  } else if (view.kind === 'typed') {
    if (fields.gl_submit !== undefined || fields.key_enter_field === 'gl_text') {
      let text = trim(fields.gl_text);
      if (Buffer.byteLength(text) > MAX_TEXT) text = cut(text, MAX_TEXT);
      if (text === '') return undefined;
      return { type: 'answer', answer: { kind: 'text', value: text } };
    }
  } else if (view.kind === 'ordering' && fields.gl_submit !== undefined) {
    const items: string[] = [];
    for (let i = 1; i <= (view.items ?? []).length; i++) {
      const item = picked(fields[`gl_order_${i}`], view.items ?? []);
      if (item === undefined) return undefined;
      items.push(item);
    }
    return { type: 'answer', answer: { kind: 'order', items } };
  } else if (view.kind === 'matching' && fields.gl_submit !== undefined) {
    const right: string[] = [];
    for (let i = 1; i <= (view.left ?? []).length; i++) {
      const item = picked(fields[`gl_pair_${i}`], view.right ?? []);
      if (item === undefined) return undefined;
      right.push(item);
    }
    return { type: 'answer', answer: { kind: 'pairs', right } };
  }
  if (fields.gl_later !== undefined || fields.quit !== undefined) return { type: 'dismiss' };
  return undefined;
}

export function describeAnswer(
  answer: Partial<Answer> | undefined,
  view: Partial<View> = {},
): string {
  const a = (answer ?? {}) as Record<string, unknown>;
  if (a.kind === 'choice') return view.choices?.[Number(a.index ?? 0)] ?? String(a.index);
  if (a.kind === 'boolean') return a.value ? 'True' : 'False';
  if (a.kind === 'text') return String(a.value ?? '');
  if (a.kind === 'order') return ((a.items as string[]) ?? []).join(' -> ');
  if (a.kind === 'pairs') {
    return ((a.right as string[]) ?? [])
      .map((right, i) => `${view.left?.[i] ?? '?'} = ${right}`)
      .join('\n');
  }
  return '';
}

export interface Feedback {
  correct: boolean;
  timedOut?: boolean;
  correctAnswer?: Answer;
  explanation?: string;
  learnMore?: { title?: string; body?: string };
}

export function feedbackFormspec(feedback: Feedback, challenge?: Challenge): string {
  const view = challenge?.view ?? {};
  const t = feedback.timedOut ? 'Time is up.' : feedback.correct ? 'Right!' : 'Not quite.';
  let text = '';
  if (!feedback.correct) text = `Answer: ${describeAnswer(feedback.correctAnswer, view)}\n\n`;
  text += plain(feedback.explanation);
  if (feedback.learnMore?.body) {
    text += `\n\n${plain(feedback.learnMore.title ?? '')}\n${plain(feedback.learnMore.body)}`;
  }
  return (
    'formspec_version[4]' +
    `size[${WIDTH},6.6]` +
    `label[0.5,0.6;${escape(t)}]` +
    `textarea[0.5,1;${WIDTH - 1},4.2;;;${escape(text)}]` +
    'button_exit[4,5.5;4,0.8;gl_ok;OK]'
  );
}

export function lessonFormspec(lesson: { title?: string; body?: string }): string {
  return (
    'formspec_version[4]' +
    `size[${WIDTH},8]` +
    `label[0.5,0.6;${escape(lesson.title ?? '')}]` +
    `textarea[0.5,1;${WIDTH - 1},5.6;;;${escape(plain(lesson.body))}]` +
    'button_exit[4,6.9;4,0.8;gl_continue;Continue]'
  );
}

export function itemCount(amount: unknown, perItem: unknown, max: unknown): number {
  const a = Number(amount) || 0;
  const per = Math.max(1, Number(perItem) || 25);
  const most = Math.max(1, Number(max) || 5);
  if (a <= 0) return 0;
  return Math.min(most, Math.max(1, Math.ceil(a / per)));
}

export function pickItem(candidates: (string | undefined)[], registered: Record<string, unknown>) {
  return candidates.find((name) => name && registered[name] !== undefined);
}

export function region(pos: { x: number; z: number } | undefined, size: unknown) {
  const s = Number(size) || 0;
  if (s <= 0 || !pos) return undefined;
  return `${Math.floor(pos.x / s)},${Math.floor(pos.z / s)}`;
}

export function parseConnect(param: string): [number, string] | [undefined, string] {
  const match = /^\s*(\d+)\s+(\S+)\s*$/.exec(param);
  const port = Number(match?.[1]);
  if (!match || !port || port < 1 || port > 65535) {
    return [
      undefined,
      'Usage: /gl_connect <port> <token> (both are shown in the Game Learning app)',
    ];
  }
  const token = match[2] ?? '';
  if (token.length < 8 || token.length > 256 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return [undefined, 'That token does not look right: copy it from the Game Learning app.'];
  }
  return [port, token];
}
