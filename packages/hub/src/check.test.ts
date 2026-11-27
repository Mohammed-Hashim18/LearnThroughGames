import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import { correctAnswer } from '@game-learning/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkFilePath, checkQuestions, checkStatus, submitCheck } from './check.ts';

const examplePack = resolve(import.meta.dirname, '../../../content/examples/arabic-animals');

let home: string;
const previous = process.env.GAME_LEARNING_HOME;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'gl-check-'));
  process.env.GAME_LEARNING_HOME = home;
});
afterEach(() => {
  if (previous === undefined) delete process.env.GAME_LEARNING_HOME;
  else process.env.GAME_LEARNING_HOME = previous;
});

describe('the learning check on disk', () => {
  // Reads the Arabic example pack several times: allow for a busy PC (or CI).
  it('keeps the same questions, marks answers and shows the gain', {
    timeout: 30_000,
  }, async () => {
    const pack = new Pack(examplePack);
    const all = new Map((await pack.readQuestions()).map((q) => [q.id, q]));

    expect((await checkStatus(examplePack)).summary).toEqual({ checks: 0 });
    const first = await checkQuestions(examplePack, () => 0.3);
    expect(first.questions).toHaveLength(5);
    for (const q of first.questions)
      expect(['multiple-choice', 'true-false']).toContain(q.view.kind);

    // Before: 2 right (the rest unanswered).
    const right = (id: string) => correctAnswer(all.get(id) as never);
    const before = await submitCheck(
      examplePack,
      first.questions.map((q, i) => ({ id: q.id, answer: i < 2 ? right(q.id) : null })),
      new Date('2026-11-27T10:00:00Z'),
    );
    expect(before.result).toMatchObject({ right: 2, total: 5 });

    // Later: the same questions, 4 right.
    const again = await checkQuestions(examplePack, () => 0.9);
    expect(again.questions.map((q) => q.id)).toEqual(first.questions.map((q) => q.id));
    const after = await submitCheck(
      examplePack,
      again.questions.map((q, i) => ({ id: q.id, answer: i < 4 ? right(q.id) : null })),
      new Date('2026-11-29T10:00:00Z'),
    );
    expect(after.summary).toMatchObject({
      checks: 2,
      gain: 2,
      first: { right: 2 },
      latest: { right: 4 },
    });
    expect(after.report).toContain('2026-11-27: 2/5');
    expect(after.report).toContain('Change: +2');

    // Stored in this player's folder (the test home), nowhere else.
    const file = checkFilePath((await pack.manifest()).id);
    expect(file).toContain(basename(home));
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8')).results).toHaveLength(2);
  });

  it('refuses to mark a check that was never started', async () => {
    await expect(submitCheck(examplePack, [])).rejects.toThrow();
  });
});
