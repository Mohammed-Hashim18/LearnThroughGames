import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Answer, ChallengeKind, ChallengeMessage } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import * as logic from './logic-port.ts';

const modDir = join(import.meta.dirname, '../mods/game_learning');
const lua = (file: string) => readFileSync(join(modDir, file), 'utf8');

const challenge = (view: logic.View, extra: Partial<logic.Challenge> = {}): logic.Challenge => ({
  id: 'c1',
  reason: 'player.died',
  view,
  ...extra,
});

/** The answer must be a valid protocol answer (what the hub's zod schema accepts). */
function answerOf(action: logic.Action) {
  expect(action?.type).toBe('answer');
  const answer = (action as { answer: unknown }).answer;
  expect(Answer.safeParse(answer).success).toBe(true);
  return answer;
}

describe('formspec text', () => {
  it('escapes the characters formspecs treat specially', () => {
    expect(logic.escape('a[b];c,d\\e')).toBe('a\\[b\\]\\;c\\,d\\\\e');
    expect(logic.escape(undefined)).toBe('');
  });

  it('turns Markdown into plain text', () => {
    expect(logic.plain('# Stars\n**The Sun** is a [star](https://x). `ok`')).toBe(
      'Stars\nThe Sun is a star. ok',
    );
  });

  it('cuts long text between characters, never inside an Arabic letter', () => {
    const cut = logic.cut('ببب', 5); // 2 bytes each
    expect(cut).toBe('بب');
    expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(5);
  });
});

describe('question formspecs', () => {
  it('draws one button per choice, numbered, with Later', () => {
    const form = logic.questionFormspec(
      challenge({ kind: 'multiple-choice', prompt: 'Which; one?', choices: ['Mars', 'Venus, 2'] }),
    );
    expect(form).toContain('formspec_version[4]');
    expect(form).toContain('label[0.5,0.6;You fell! Answer to recover.]');
    expect(form).toContain('textarea[0.5,1;11,2.4;;;Which\\; one?]');
    expect(form).toContain('button[0.5,3.6;11,0.8;gl_choice_1;1. Mars]');
    expect(form).toContain('button[0.5,4.6;11,0.8;gl_choice_2;2. Venus\\, 2]');
    expect(form).toContain('button_exit[0.5,5.8;3,0.8;gl_later;Later]');
    expect(form).toContain('size[12,7]');
  });

  it('draws true/false, typed, ordering and matching; nothing for unknown kinds', () => {
    expect(logic.questionFormspec(challenge({ kind: 'true-false', prompt: 'p' }))).toContain(
      'gl_true;True]',
    );
    const typed = logic.questionFormspec(challenge({ kind: 'typed', prompt: 'p' }));
    expect(typed).toContain('field[0.5,4;8,0.8;gl_text;Your answer;]');
    expect(typed).toContain('field_close_on_enter[gl_text;false]');
    const ordering = logic.questionFormspec(
      challenge({ kind: 'ordering', prompt: 'p', items: ['b', 'a,c'] }),
    );
    expect(ordering).toContain('dropdown[1.2,3.6;10.3,0.8;gl_order_1;b,a\\,c;1;true]');
    expect(ordering).toContain('dropdown[1.2,4.6;10.3,0.8;gl_order_2;b,a\\,c;2;true]');
    const matching = logic.questionFormspec(
      challenge({ kind: 'matching', prompt: 'p', left: ['Sun', 'Moon'], right: ['moon', 'star'] }),
    );
    expect(matching).toContain('label[0.5,4;Sun]');
    expect(matching).toContain('dropdown[6,4.6;5.5,0.8;gl_pair_2;moon,star;2;true]');
    expect(logic.questionFormspec(challenge({ kind: 'drawing' }))).toBeUndefined();
  });

  it('shows the time limit in the title', () => {
    expect(logic.title({ reason: 'player.rested', timeLimitSeconds: 30 })).toBe(
      'A quiet moment: a question. (30 s)',
    );
  });

  it('draws every kind the mod declares', () => {
    const views: Record<string, logic.View> = {
      'multiple-choice': { kind: 'multiple-choice', prompt: 'p', choices: ['a'] },
      'true-false': { kind: 'true-false', prompt: 'p' },
      typed: { kind: 'typed', prompt: 'p' },
      ordering: { kind: 'ordering', prompt: 'p', items: ['a', 'b'] },
      matching: { kind: 'matching', prompt: 'p', left: ['a'], right: ['b'] },
    };
    for (const kind of logic.QUESTION_KINDS) {
      const message = { type: 'challenge', id: 'c', reason: 'r', language: 'en', offer: [] };
      expect(ChallengeMessage.safeParse({ ...message, view: views[kind] }).success).toBe(true);
      expect(logic.questionFormspec(challenge(views[kind] as logic.View))).toBeTypeOf('string');
    }
  });
});

describe('reading the answer from formspec fields', () => {
  it('multiple choice: the pressed button, 0-based for the hub', () => {
    const c = challenge({ kind: 'multiple-choice', prompt: 'p', choices: ['a', 'b', 'c'] });
    expect(answerOf(logic.parseAnswer(c, { gl_choice_3: '3. c' }))).toEqual({
      kind: 'choice',
      index: 2,
    });
  });

  it('true/false', () => {
    const c = challenge({ kind: 'true-false', prompt: 'p' });
    expect(answerOf(logic.parseAnswer(c, { gl_false: 'False' }))).toEqual({
      kind: 'boolean',
      value: false,
    });
  });

  it('typed: the Answer button or Enter; empty answers wait; long ones are cut', () => {
    const c = challenge({ kind: 'typed', prompt: 'p' });
    expect(answerOf(logic.parseAnswer(c, { gl_text: '  star ', gl_submit: 'Answer' }))).toEqual({
      kind: 'text',
      value: 'star',
    });
    expect(
      answerOf(
        logic.parseAnswer(c, { gl_text: 'نجم', key_enter: 'true', key_enter_field: 'gl_text' }),
      ),
    ).toEqual({ kind: 'text', value: 'نجم' });
    expect(logic.parseAnswer(c, { gl_text: '   ', gl_submit: 'Answer' })).toBeUndefined();
    const long = answerOf(logic.parseAnswer(c, { gl_text: 'x'.repeat(300), gl_submit: '' })) as {
      value: string;
    };
    expect(long.value).toHaveLength(200);
  });

  it('ordering: dropdown indexes (or item texts on old clients) become item texts', () => {
    const c = challenge({ kind: 'ordering', prompt: 'p', items: ['b', 'a'] });
    expect(
      answerOf(logic.parseAnswer(c, { gl_order_1: '2', gl_order_2: '1', gl_submit: 'Answer' })),
    ).toEqual({ kind: 'order', items: ['a', 'b'] });
    expect(
      answerOf(logic.parseAnswer(c, { gl_order_1: 'a', gl_order_2: 'b', gl_submit: 'Answer' })),
    ).toEqual({ kind: 'order', items: ['a', 'b'] });
    expect(logic.parseAnswer(c, { gl_order_1: '9', gl_submit: 'Answer' })).toBeUndefined();
    // Changing a dropdown alone sends nothing.
    expect(logic.parseAnswer(c, { gl_order_1: '2' })).toBeUndefined();
  });

  it('matching: the right item for each left item', () => {
    const c = challenge({
      kind: 'matching',
      prompt: 'p',
      left: ['Sun', 'Moon'],
      right: ['moon', 'star'],
    });
    expect(
      answerOf(logic.parseAnswer(c, { gl_pair_1: '2', gl_pair_2: '1', gl_submit: 'Answer' })),
    ).toEqual({ kind: 'pairs', right: ['star', 'moon'] });
  });

  it('Later or closing the form dismisses the question', () => {
    const c = challenge({ kind: 'true-false', prompt: 'p' });
    expect(logic.parseAnswer(c, { gl_later: 'Later', quit: 'true' })).toEqual({ type: 'dismiss' });
    expect(logic.parseAnswer(c, { quit: 'true' })).toEqual({ type: 'dismiss' });
    expect(logic.parseAnswer(c, {})).toBeUndefined();
  });
});

describe('feedback and lessons', () => {
  it('shows the right answer after a wrong one, with the explanation', () => {
    const form = logic.feedbackFormspec(
      {
        correct: false,
        correctAnswer: { kind: 'choice', index: 1 },
        explanation: 'It is **Venus**.',
        learnMore: { title: 'Planets', body: 'Venus is hot.' },
      },
      challenge({ kind: 'multiple-choice', prompt: 'p', choices: ['Mars', 'Venus'] }),
    );
    expect(form).toContain('label[0.5,0.6;Not quite.]');
    expect(form).toContain('Answer: Venus\n\nIt is Venus.\n\nPlanets\nVenus is hot.');
    expect(logic.feedbackFormspec({ correct: true, explanation: '' })).toContain('Right!');
    expect(logic.feedbackFormspec({ correct: false, timedOut: true })).toContain('Time is up.');
  });

  it('describes every answer kind', () => {
    expect(logic.describeAnswer({ kind: 'boolean', value: true })).toBe('True');
    expect(logic.describeAnswer({ kind: 'order', items: ['a', 'b'] })).toBe('a -> b');
    expect(logic.describeAnswer({ kind: 'pairs', right: ['x'] }, { left: ['L'] })).toBe('L = x');
  });

  it('shows a lesson with Continue', () => {
    expect(logic.lessonFormspec({ title: 'Stars', body: '# Sun\nA star.' })).toContain(
      'textarea[0.5,1;11,5.6;;;Sun\nA star.]button_exit[4,6.9;4,0.8;gl_continue;Continue]',
    );
  });
});

describe('rewards, regions, /gl_connect', () => {
  it('turns the app reward into 1..max items', () => {
    expect(logic.itemCount(50, 25, 5)).toBe(2);
    expect(logic.itemCount(1, 25, 5)).toBe(1);
    expect(logic.itemCount(1000, 25, 5)).toBe(5);
    expect(logic.itemCount(0, 25, 5)).toBe(0);
  });

  it('picks the first reward item that exists in the running game', () => {
    const registered = { 'default:apple': {}, 'farming:bread': {} };
    expect(logic.pickItem(['', 'farming:bread', 'default:apple'], registered)).toBe(
      'farming:bread',
    );
    expect(logic.pickItem(['mymod:cake', 'default:apple'], registered)).toBe('default:apple');
    expect(logic.pickItem(['mcl_core:apple'], registered)).toBeUndefined();
  });

  it('names regions of the world, or none when off', () => {
    expect(logic.region({ x: 300, z: -10 }, 256)).toBe('1,-1');
    expect(logic.region({ x: 300, z: -10 }, 0)).toBeUndefined();
  });

  it('reads /gl_connect <port> <token>', () => {
    expect(logic.parseConnect(' 47474  3f9c0a1b2c3d4e5f ')).toEqual([47474, '3f9c0a1b2c3d4e5f']);
    expect(logic.parseConnect('47474')[0]).toBeUndefined();
    expect(logic.parseConnect('70000 3f9c0a1b2c3d4e5f')[0]).toBeUndefined();
    expect(logic.parseConnect('47474 bad;token')[0]).toBeUndefined();
  });
});

/** Strings and comments removed, so keywords can be counted. */
function luaCode(source: string): string {
  return source
    .replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, '')
    .replace(/--[^\n]*/g, '')
    .replace(/\[(=*)\[[\s\S]*?\]\1\]/g, '""')
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''");
}

describe('the Lua files', () => {
  const files = readdirSync(modDir).filter((f) => f.endsWith('.lua'));

  it('has every block closed (function/if/do … end)', () => {
    expect(files.sort()).toEqual(['hub.lua', 'init.lua', 'logic.lua']);
    for (const file of files) {
      const code = luaCode(lua(file));
      const count = (word: string) => code.match(new RegExp(`\\b${word}\\b`, 'g'))?.length ?? 0;
      expect(count('function') + count('if') + count('do'), file).toBe(count('end'));
      for (const [open, close] of [
        ['(', ')'],
        ['{', '}'],
        ['[', ']'],
      ] as const) {
        expect(code.split(open).length, `${file} ${open}${close}`).toBe(code.split(close).length);
      }
    }
  });

  it('logic.lua and the TypeScript copy have the same functions and question kinds', () => {
    const source = lua('logic.lua');
    const luaFunctions = [...source.matchAll(/^function M\.(\w+)\(/gm)].map((m) =>
      (m[1] ?? '').replace(/_(\w)/g, (_, c: string) => c.toUpperCase()),
    );
    const ported = Object.entries(logic)
      .filter(([, v]) => typeof v === 'function')
      .map(([k]) => k);
    expect(luaFunctions.sort()).toEqual(ported.sort());
    const kinds = /M\.QUESTION_KINDS = \{([^}]*)\}/.exec(source)?.[1] ?? '';
    expect([...kinds.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual(logic.QUESTION_KINDS);
    for (const kind of logic.QUESTION_KINDS) expect(ChallengeKind.options).toContain(kind);
  });

  it('init.lua declares only standard events and effects', () => {
    const init = lua('init.lua');
    for (const name of [
      'play.started',
      'play.stopped',
      'player.died',
      'player.rested',
      'area.entered',
      'currency.grant',
      'health.restore',
      'message.show',
    ]) {
      expect(init).toContain(`"${name}"`);
    }
    // HTTP is only asked for at load time, as Luanti requires.
    expect(init).toMatch(/^local http = core\.request_http_api/m);
  });

  it('hub.lua uses the bridge routes and headers the hub expects', () => {
    const hub = lua('hub.lua');
    for (const route of [
      '/game/hello',
      '/game/poll',
      '/game/event',
      '/game/answer',
      '/game/effect-result',
      '/game/bye',
    ]) {
      expect(hub).toContain(`"${route}"`);
    }
    expect(hub).toContain('X-Game-Learning-Session: ');
    expect(hub).toContain('Authorization: Bearer ');
    expect(hub).toContain('Content-Type: application/json');
  });
});
