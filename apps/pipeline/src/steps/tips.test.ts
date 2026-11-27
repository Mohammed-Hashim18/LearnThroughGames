import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Fact, PackManifest, Question } from '@game-learning/content';
import { Pack } from '@game-learning/content/fs';
import type { GenerateJsonRequest, LlmProvider } from '@game-learning/providers';
import { afterEach, describe, expect, it } from 'vitest';
import type { StepContext } from '../context.ts';
import { checkerLadder, proposedTips, tips, withNewTips } from './tips.ts';

const manifest: PackManifest = {
  formatVersion: 1,
  id: 'test-pack',
  title: 'Test',
  language: 'en',
  subject: 'science',
  audience: { grade: 4 },
  source: { title: 'Test', pageOffset: 0 },
  units: [{ id: 'u1', title: 'U1', lessons: [{ id: 'u1-l1', title: 'L1', pages: [1, 1] }] }],
};

const facts: Fact[] = [
  {
    id: 'u1-l1-f01',
    unitId: 'u1',
    lessonId: 'u1-l1',
    statement: 'Earth is the third planet from the Sun.',
    kind: 'fact',
    pages: [1],
    importance: 'core',
  },
];

const base = { factIds: ['u1-l1-f01'], explanation: 'Earth is third.', difficulty: 1 };
const questions: Question[] = [
  {
    ...base,
    id: 'u1-l1-q01',
    type: 'multiple-choice',
    prompt: 'Which planet is third from the Sun?',
    choices: ['Mars', 'Earth', 'Venus'],
    answerIndex: 1,
  },
  { ...base, id: 'u1-l1-q02', type: 'true-false', prompt: 'Earth is third.', answer: true },
  { ...base, id: 'u1-l1-q03', type: 'true-false', prompt: 'Mars is third.', answer: false },
];

/** A fake model: answers each call from a script, and records what it was asked. */
function fakeLlm(replies: unknown[]) {
  const calls: GenerateJsonRequest<unknown>[] = [];
  const llm: LlmProvider & { calls: typeof calls } = {
    id: 'fake',
    calls,
    get lastModel() {
      const last = calls.at(-1);
      return last?.models?.[0];
    },
    generateText: async () => '',
    async generateJson<T>(req: GenerateJsonRequest<T>): Promise<T> {
      calls.push(req as GenerateJsonRequest<unknown>);
      const reply = replies.shift();
      if (reply === undefined) throw new Error('no more fake replies');
      return req.schema.parse(reply);
    },
  };
  return llm;
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeContext(llm: LlmProvider, force = false, start: Question[] = questions) {
  const dir = mkdtempSync(join(tmpdir(), 'gl-tips-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'pack.json'), JSON.stringify(manifest));
  writeFileSync(join(dir, 'facts.json'), JSON.stringify(facts));
  writeFileSync(join(dir, 'questions.json'), JSON.stringify(start));
  const logs: string[] = [];
  const ctx: StepContext = {
    pack: new Pack(dir),
    manifest,
    llm,
    models: { hard: ['strong', 'second'], easy: ['easy'] },
    force,
    log: (m) => logs.push(m),
  };
  return { ctx, logs };
}

describe('tips step', () => {
  it('writes tips, then keeps only the ones the second model approves', async () => {
    const llm = fakeLlm([
      {
        tips: [
          { questionId: 'u1-l1-q01', tip: 'My Very Easy Method: M-V-E, and E is Earth, third!' },
          { questionId: 'u1-l1-q02', tip: 'Count: Mercury, Venus, then us, Earth, number three.' },
          { questionId: 'u1-l1-q03', tip: '' },
          { questionId: 'not-a-question', tip: 'ignored' },
        ],
      },
      {
        verdicts: [
          { questionId: 'u1-l1-q01', keep: true, reason: 'ok' },
          { questionId: 'u1-l1-q02', keep: false, reason: 'confusing' },
        ],
      },
    ]);
    const { ctx, logs } = makeContext(llm);
    await tips(ctx);

    const saved = await ctx.pack.readQuestions();
    expect(saved.find((q) => q.id === 'u1-l1-q01')?.tip).toBe(
      'My Very Easy Method: M-V-E, and E is Earth, third!',
    );
    expect(saved.find((q) => q.id === 'u1-l1-q02')?.tip).toBeUndefined();
    expect(saved.find((q) => q.id === 'u1-l1-q03')?.tip).toBeUndefined();
    // The writer used the first model; the check runs on the other one.
    expect(llm.calls[0]?.models).toEqual(['strong', 'second']);
    expect(llm.calls[1]?.models).toEqual(['second']);
    // The checker sees the answer key and the tip, not the empty ones.
    const checked = JSON.stringify(llm.calls[1]?.parts);
    expect(checked).toContain('(✓) Earth');
    expect(checked).not.toContain('u1-l1-q03');
    expect(logs.some((l) => l.includes('dropped the tip of u1-l1-q02: confusing'))).toBe(true);
    expect(logs.at(-1)).toBe('tips: 2 written, 1 kept after the check');
  });

  it('skips lessons whose questions all have tips, unless --force', async () => {
    const withTips = questions.map((q) => ({ ...q, tip: 'old tip' }));
    const llm = fakeLlm([]);
    await tips(makeContext(llm, false, withTips).ctx);
    expect(llm.calls).toHaveLength(0);

    const again = fakeLlm([
      { tips: [{ questionId: 'u1-l1-q01', tip: 'new tip' }] },
      { verdicts: [{ questionId: 'u1-l1-q01', keep: true, reason: '' }] },
    ]);
    const { ctx } = makeContext(again, true, withTips);
    await tips(ctx);
    const saved = await ctx.pack.readQuestions();
    expect(saved.map((q) => q.tip)).toEqual(['new tip', undefined, undefined]);
  });

  it('does not call the checker when no tip was written', async () => {
    const llm = fakeLlm([{ tips: [] }]);
    await tips(makeContext(llm).ctx);
    expect(llm.calls).toHaveLength(1);
  });
});

describe('proposedTips', () => {
  it('drops empty, unknown and too long tips and tidies spaces', () => {
    const long = Array.from({ length: 31 }, () => 'word').join(' ');
    const result = proposedTips(questions, [
      { questionId: 'u1-l1-q01', tip: '  a   tip ' },
      { questionId: 'u1-l1-q02', tip: long },
      { questionId: 'x', tip: 'tip' },
    ]);
    expect([...result]).toEqual([['u1-l1-q01', 'a tip']]);
  });
});

describe('withNewTips', () => {
  it('only changes the questions worked on', () => {
    const start = questions.map((q) => ({ ...q, tip: 'old' }));
    const result = withNewTips(start, [start[0] as Question], new Map());
    expect(result.map((q) => q.tip)).toEqual([undefined, 'old', 'old']);
  });
});

describe('checkerLadder', () => {
  it('prefers models other than the writer, but never returns an empty ladder', () => {
    expect(checkerLadder(['a', 'b'], 'a')).toEqual(['b']);
    expect(checkerLadder(['a'], 'a')).toEqual(['a']);
    expect(checkerLadder(['a', 'b'], undefined)).toEqual(['a', 'b']);
  });
});
