import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import type { LlmProvider } from '@game-learning/providers';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LADDERS, type StepContext } from '../context.ts';
import { check } from './check.ts';

const examples = resolve(import.meta.dirname, '../../../../content/examples');

/** The check never calls the AI: any call fails the test. */
const noAi: LlmProvider = {
  id: 'none',
  generateText: () => Promise.reject(new Error('check must not call the AI')),
  generateJson: () => Promise.reject(new Error('check must not call the AI')),
};

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of an example pack in a temporary folder, and a small context that logs into an array. */
async function setup(example: string) {
  const dir = mkdtempSync(join(tmpdir(), 'gl-check-'));
  dirs.push(dir);
  cpSync(join(examples, example), dir, { recursive: true });
  const pack = new Pack(dir);
  const log: string[] = [];
  const ctx: StepContext = {
    pack,
    manifest: await pack.manifest(),
    llm: noAi,
    models: DEFAULT_LADDERS,
    force: false,
    log: (message) => log.push(message),
  };
  const questionsFile = join(dir, 'questions.json');
  const editQuestions = (edit: (questions: { id: string; factIds: string[] }[]) => unknown[]) => {
    const questions = JSON.parse(readFileSync(questionsFile, 'utf8'));
    writeFileSync(questionsFile, JSON.stringify(edit(questions), null, 2));
  };
  return { ctx, log, dir, editQuestions };
}

describe('check (offline pack check)', () => {
  it('a pack where every fact is tested has no "not tested" line', async () => {
    const { ctx, log } = await setup('solar-system');
    const report = await check(ctx);
    expect(log.some((l) => l.includes('not tested'))).toBe(false);
    expect(log.some((l) => l.includes('unknown fact ids'))).toBe(false);
    expect(report.totalFacts).toBe(6);
    expect(report.unknownFactIds).toEqual([]);
    expect(log.at(0)).toContain('9 questions');
  });

  it('removing the only question about a fact reports that fact as not tested', async () => {
    const { ctx, log, editQuestions } = await setup('solar-system');
    // u1-l1-f02 (eight planets) is tested only by q02.
    editQuestions((questions) => questions.filter((q) => q.id !== 'u1-l1-q02'));
    await check(ctx);
    expect(log).toContain('check: not tested: u1-l1-f02');
  });

  it('a question citing a fact id that does not exist is reported', async () => {
    const { ctx, log, editQuestions } = await setup('solar-system');
    editQuestions((questions) =>
      questions.map((q) => (q.id === 'u1-l1-q01' ? { ...q, factIds: ['u1-l1-f99'] } : q)),
    );
    const report = await check(ctx);
    expect(report.unknownFactIds).toEqual(['u1-l1-f99']);
    expect(log).toContain('check: unknown fact ids: u1-l1-f99');
  });

  it('facts no lesson teaches are listed, and the report is written to coverage.json', async () => {
    // The solar-system example has no lessons: every fact is "not taught".
    const { ctx, log, dir } = await setup('solar-system');
    const report = await check(ctx);
    expect(report.coveredFacts).toBe(0);
    expect(report.missingFactIds).toHaveLength(6);
    expect(log.some((l) => l.startsWith('check: not taught: u1-l1-f01'))).toBe(true);
    const written = JSON.parse(readFileSync(join(dir, 'coverage.json'), 'utf8'));
    expect(written.missingFactIds).toEqual(report.missingFactIds);
  });

  it('a pack with lessons counts the facts they teach', async () => {
    const { ctx } = await setup('notes-sample');
    const report = await check(ctx);
    expect(report.totalFacts).toBeGreaterThan(0);
    expect(report.coveredFacts).toBe(report.totalFacts - report.missingFactIds.length);
    expect(report.coveredFacts).toBeGreaterThan(0);
  });

  it('a multiple-choice answer outside its choices is reported', async () => {
    const { ctx, log, editQuestions } = await setup('solar-system');
    editQuestions((questions) =>
      questions.map((q) => (q.id === 'u1-l1-q02' ? { ...q, answerIndex: 3 } : q)),
    );
    // q02 has 4 choices, so index 3 is fine; q06 has 3 choices, so 3 is out of range.
    editQuestions((questions) =>
      questions.map((q) => (q.id === 'u1-l1-q06' ? { ...q, answerIndex: 3 } : q)),
    );
    await check(ctx);
    expect(log).toContain('check: u1-l1-q06 answerIndex is out of range');
    expect(log).not.toContain('check: u1-l1-q02 answerIndex is out of range');
  });

  it('duplicate fact ids are reported', async () => {
    const { ctx, log, dir } = await setup('solar-system');
    const factsFile = join(dir, 'facts.json');
    const facts = JSON.parse(readFileSync(factsFile, 'utf8'));
    writeFileSync(factsFile, JSON.stringify([...facts, facts[0]], null, 2));
    await check(ctx);
    expect(log).toContain('check: duplicate fact ids: u1-l1-f01');
  });
});
