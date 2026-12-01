import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { emptyReview, type PackReview, recordDecision, validateEdit } from '@game-learning/content';
import { Pack } from '@game-learning/content/fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHub } from './create.ts';
import { packReport, reportHtml } from './report.ts';
import {
  exportReviewedPack,
  findReviewFile,
  readReview,
  readReviewedPack,
  reviewFileFor,
  userReviewFile,
  writeReview,
} from './review.ts';

const examplePack = resolve(import.meta.dirname, '../../../content/examples/solar-system');
const previous = process.env.GAME_LEARNING_HOME;
let home: string;
let packDir: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'gl-review-'));
  process.env.GAME_LEARNING_HOME = home;
  packDir = join(home, 'pack');
  cpSync(examplePack, packDir, { recursive: true });
});
afterEach(() => {
  if (previous === undefined) delete process.env.GAME_LEARNING_HOME;
  else process.env.GAME_LEARNING_HOME = previous;
});

/** Removes the first question, edits the second, keeps the rest. */
async function fullReview(): Promise<PackReview> {
  const pack = new Pack(packDir);
  const manifest = await pack.manifest();
  const questions = await pack.readQuestions();
  const now = new Date('2026-11-28T09:00:00Z');
  let review: PackReview = { ...emptyReview(manifest.id), reviewer: 'Ms Huda' };
  const [first, second, ...rest] = questions;
  if (!first || !second) throw new Error('example pack is too small');
  review = recordDecision(review, questions, first.id, 'remove', now);
  const edit = validateEdit(second, { ...second, prompt: 'Edited by the teacher?' });
  if (!edit.ok) throw new Error('bad edit');
  review = recordDecision(review, questions, second.id, 'edit', now, edit.question);
  for (const q of rest) review = recordDecision(review, questions, q.id, 'keep', now);
  return review;
}

describe('review files', () => {
  it('lives next to the pack, or in the app folder for built-in packs', () => {
    expect(reviewFileFor(packDir, 'p', false)).toBe(join(packDir, 'review.json'));
    expect(reviewFileFor(packDir, 'p', true)).toBe(join(home, 'reviews', 'p.json'));
    expect(findReviewFile(packDir, 'p')).toBeUndefined();
    writeReview(userReviewFile('p'), emptyReview('p'));
    expect(findReviewFile(packDir, 'p')).toBe(userReviewFile('p'));
    // The app's own copy wins: a review.json inside a built-in pack must not hide it.
    writeReview(join(packDir, 'review.json'), emptyReview('p'));
    expect(findReviewFile(packDir, 'p')).toBe(userReviewFile('p'));
  });

  it('uses the review.json in the pack folder when the app has none', () => {
    writeReview(join(packDir, 'review.json'), emptyReview('p'));
    expect(findReviewFile(packDir, 'p')).toBe(join(packDir, 'review.json'));
  });

  it('ignores a broken file and the review of another pack', () => {
    const logs: string[] = [];
    const file = join(home, 'r.json');
    writeFileSync(file, '{ broken');
    expect(readReview(file, 'p', (m) => logs.push(m))).toBeUndefined();
    writeReview(file, emptyReview('other'));
    expect(readReview(file, 'p', (m) => logs.push(m))).toBeUndefined();
    expect(logs).toHaveLength(2);
  });
});

describe('a pack with a review', () => {
  it('is loaded with removed questions left out and edits used, without changing its files', async () => {
    const before = readFileSync(join(packDir, 'questions.json'), 'utf8');
    const review = await fullReview();
    writeReview(join(packDir, 'review.json'), review);
    const reviewed = await readReviewedPack(packDir);
    expect(reviewed.questions).toHaveLength(reviewed.original.length - 1);
    expect(reviewed.questions.map((q) => q.id)).not.toContain(reviewed.original[0]?.id);
    expect(reviewed.questions[0]?.prompt).toBe('Edited by the teacher?');
    expect(reviewed.badge).toMatchObject({ state: 'checked', reviewer: 'Ms Huda' });
    expect(readFileSync(join(packDir, 'questions.json'), 'utf8')).toBe(before);
    // The edited question's recording reads the old text.
    expect([...reviewed.edited]).toEqual([reviewed.original[1]?.id]);
  });

  it('ignores a review that removes every question (the pack must still run)', async () => {
    const pack = new Pack(packDir);
    const manifest = await pack.manifest();
    const questions = await pack.readQuestions();
    let review = emptyReview(manifest.id);
    for (const q of questions) {
      review = recordDecision(review, questions, q.id, 'remove', new Date('2026-11-28T09:00:00Z'));
    }
    writeReview(join(packDir, 'review.json'), review);
    const logs: string[] = [];
    const reviewed = await readReviewedPack(packDir, (m) => logs.push(m));
    expect(reviewed.questions).toHaveLength(questions.length);
    expect(reviewed.edited.size).toBe(0);
    expect(logs.some((m) => m.includes('removes every question'))).toBe(true);
  });

  it('the hub never has the removed question', async () => {
    const review = await fullReview();
    writeReview(userReviewFile(review.packId), review);
    const running = await createHub({ packDir, port: 0 });
    try {
      expect(running.questions).toBe(8);
      expect(running.review.state).toBe('checked');
    } finally {
      await running.stop();
    }
  });

  it('shows the badge in the progress report', async () => {
    writeReview(join(packDir, 'review.json'), await fullReview());
    const report = await packReport(packDir, { version: 1, xp: 0, streak: 0, cards: {} });
    expect(report.review?.state).toBe('checked');
    const html = reportHtml(report, { title: 'x', language: 'en' });
    expect(html).toContain('Checked by a teacher');
    expect(html).toContain('by Ms Huda');
    expect(reportHtml(report, { title: 'x', language: 'ar' })).toContain('راجعه معلّم');
  });

  it('exports a reviewed copy that carries the badge by itself', async () => {
    const review = await fullReview();
    writeReview(join(packDir, 'review.json'), review);
    const target = join(home, 'copy');
    const result = await exportReviewedPack(packDir, target, review);
    expect(result).toEqual({ questions: 8, badge: true });
    expect(existsSync(join(target, 'review.json'))).toBe(false);
    const copy = await readReviewedPack(target);
    expect(copy.review).toBeUndefined();
    expect(copy.badge).toMatchObject({ state: 'checked', reviewer: 'Ms Huda' });
    // A question added to the copy later is "not reviewed".
    const pack = new Pack(target);
    const qs = await pack.readQuestions();
    const extra = qs[0];
    if (!extra) throw new Error('no questions');
    await pack.writeQuestions([...qs, { ...extra, id: 'u1-l1-q99', prompt: 'A new one?' }]);
    expect((await readReviewedPack(target)).badge).toMatchObject({
      state: 'outdated',
      notReviewed: 1,
    });
    await expect(exportReviewedPack(packDir, target, review)).rejects.toThrow(/not empty/);
  });
});
