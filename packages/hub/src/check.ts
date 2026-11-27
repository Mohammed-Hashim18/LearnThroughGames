import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import {
  type CheckFile,
  type CheckResult,
  type CheckSummary,
  checkReport,
  isCorrect,
  pickCheckQuestions,
  summarizeChecks,
  toView,
} from '@game-learning/core';
import type { Answer, ChallengeView } from '@game-learning/protocol';
import { profileDir } from './profiles.ts';

/**
 * The learning check on disk (see core's check.ts): one small file per player and pack,
 * `<profile>/checks/<pack id>.json`, with the chosen questions and every result. Nothing leaves
 * the PC; the report text has no names.
 */
export function checkFilePath(packId: string): string {
  return join(profileDir(), 'checks', `${packId}.json`);
}

function readCheckFile(file: string): CheckFile | undefined {
  if (!existsSync(file)) return undefined;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as CheckFile;
    return Array.isArray(data.questionIds) && Array.isArray(data.results) ? data : undefined;
  } catch {
    return undefined;
  }
}

function writeCheckFile(file: string, data: CheckFile) {
  mkdirSync(dirname(file), { recursive: true });
  const partial = `${file}.tmp`;
  writeFileSync(partial, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(partial, file);
}

export interface CheckStatus {
  packTitle: string;
  language: string;
  summary: CheckSummary;
  /** Anonymous text with every result (to copy into a report). */
  report: string;
}

export interface CheckQuestions {
  questions: { id: string; view: ChallengeView }[];
}

async function load(packDir: string) {
  const pack = new Pack(packDir);
  const manifest = await pack.manifest();
  return { pack, manifest, file: checkFilePath(manifest.id) };
}

export async function checkStatus(packDir: string): Promise<CheckStatus> {
  const { manifest, file } = await load(packDir);
  const results = readCheckFile(file)?.results ?? [];
  return {
    packTitle: manifest.title,
    language: manifest.language,
    summary: summarizeChecks(results),
    report: checkReport(results, manifest.title),
  };
}

/** The check's questions (chosen once per player and pack, then always the same). */
export async function checkQuestions(
  packDir: string,
  random: () => number = Math.random,
): Promise<CheckQuestions> {
  const { pack, file } = await load(packDir);
  const questions = await pack.readQuestions();
  const byId = new Map(questions.map((q) => [q.id, q]));
  let saved = readCheckFile(file);
  // A pack that changed (questions gone) gets a new set; old results stay.
  if (!saved || saved.questionIds.length === 0 || saved.questionIds.some((id) => !byId.has(id))) {
    const facts = await pack.readFacts();
    saved = {
      questionIds: pickCheckQuestions(questions, facts, undefined, random),
      results: saved?.results ?? [],
    };
    writeCheckFile(file, saved);
  }
  return {
    questions: saved.questionIds.flatMap((id) => {
      const q = byId.get(id);
      return q ? [{ id, view: toView(q, random) }] : [];
    }),
  };
}

/** Marks the answers, saves the result, and returns the new status. */
export async function submitCheck(
  packDir: string,
  answers: { id: string; answer: Answer | null }[],
  now: Date = new Date(),
): Promise<CheckStatus & { result: CheckResult }> {
  const { pack, file } = await load(packDir);
  const saved = readCheckFile(file);
  if (!saved) throw new Error('no check was started for this pack');
  const questions = new Map((await pack.readQuestions()).map((q) => [q.id, q]));
  const given = new Map(answers.map((a) => [a.id, a.answer]));
  let right = 0;
  for (const id of saved.questionIds) {
    const q = questions.get(id);
    const answer = given.get(id);
    if (q && answer && isCorrect(q, answer)) right++;
  }
  const result: CheckResult = { at: now.toISOString(), right, total: saved.questionIds.length };
  saved.results.push(result);
  writeCheckFile(file, saved);
  return { ...(await checkStatus(packDir)), result };
}
