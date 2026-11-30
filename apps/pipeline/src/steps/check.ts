import { readdir, readFile } from 'node:fs/promises';
import type { CoverageReport, Fact, Lesson, Question } from '@game-learning/content';
import { answerPositions } from '../balance.ts';
import type { StepContext } from '../context.ts';
import { renderLesson } from '../render.ts';
import { type PlacedText, type WordIssue, wordCheck } from '../words.ts';

/**
 * Offline check, no AI: validates every file in the pack, re-renders the lesson Markdown,
 * reports facts that no lesson teaches or no question tests, and words that look misspelt
 * (not in the source, but one letter from a word that is; see words.ts).
 * Works the same whether the pack was written by the AI steps or by a person.
 */
export async function check(ctx: StepContext): Promise<CoverageReport> {
  const facts = await ctx.pack.readFacts();
  const lessons = await ctx.pack.readLessons();
  const questions = ctx.pack.has('questions.json') ? await ctx.pack.readQuestions() : [];
  const units = new Set(
    ctx.manifest.units.filter((u) => !ctx.unit || u.id === ctx.unit).map((u) => u.id),
  );
  const scopeFacts = facts.filter((f) => units.has(f.unitId));
  const known = new Set(facts.map((f) => f.id));

  const ids = facts.map((f) => f.id);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (duplicates.length) ctx.log(`check: duplicate fact ids: ${duplicates.join(', ')}`);

  for (const lesson of lessons) {
    await ctx.pack.writeLesson(lesson, renderLesson(lesson, ctx.manifest.language));
  }

  const taught = new Set(lessons.flatMap((l) => l.sections.flatMap((s) => s.factIds)));
  const tested = new Set(questions.flatMap((q) => q.factIds));
  const cited = [...taught, ...tested];
  const unknown = [...new Set(cited.filter((id) => !known.has(id)))];

  for (const q of questions) {
    if (q.type === 'multiple-choice' && q.answerIndex >= q.choices.length) {
      ctx.log(`check: ${q.id} answerIndex is out of range`);
    }
  }

  const untested = scopeFacts.filter((f) => !tested.has(f.id)).map((f) => f.id);
  const previous = ctx.pack.has('coverage.json') ? await ctx.pack.readCoverage() : undefined;
  const report: CoverageReport = {
    totalFacts: scopeFacts.length,
    coveredFacts: scopeFacts.filter((f) => taught.has(f.id)).length,
    missingFactIds: scopeFacts.filter((f) => !taught.has(f.id)).map((f) => f.id),
    unknownFactIds: unknown,
    // Faithfulness issues come from a review (AI `verify` or a person); keep them.
    issues: previous?.issues ?? [],
    questionIssues: previous?.questionIssues ?? [],
  };
  await ctx.pack.writeCoverage(report);

  ctx.log(
    `check: ${lessons.length} lessons, ${questions.length} questions, ` +
      `${report.coveredFacts}/${report.totalFacts} facts taught, ` +
      `${scopeFacts.length - untested.length}/${scopeFacts.length} facts tested`,
  );
  if (report.missingFactIds.length)
    ctx.log(`check: not taught: ${report.missingFactIds.join(', ')}`);
  if (untested.length) ctx.log(`check: not tested: ${untested.join(', ')}`);
  if (unknown.length) ctx.log(`check: unknown fact ids: ${unknown.join(', ')}`);
  const typos = await checkWords(ctx, facts, lessons, questions);
  for (const t of typos.slice(0, 30)) {
    ctx.log(`check: look at «${t.word}» (the source has «${t.near}») in ${t.places.join(', ')}`);
  }
  if (typos.length > 30) ctx.log(`check: … and ${typos.length - 30} more words to look at`);
  const positions = answerPositions(questions);
  const top = Math.max(0, ...positions);
  if (questions.filter((q) => q.type === 'multiple-choice').length >= 8 && top > 0.5) {
    ctx.log(
      `check: warning: ${Math.round(top * 100)}% of right answers are choice ${positions.indexOf(top) + 1}; run "balance"`,
    );
  }
  return report;
}

/** Every text the player reads, with where it is. */
export function packTexts(facts: Fact[], lessons: Lesson[], questions: Question[]): PlacedText[] {
  const texts: PlacedText[] = facts.map((f) => ({ place: f.id, text: f.statement }));
  for (const l of lessons) {
    const parts = [l.title, ...l.sections.flatMap((s) => [s.title ?? '', s.body])];
    texts.push({ place: l.id, text: parts.join('\n') });
  }
  for (const q of questions) {
    const parts = [q.prompt, q.explanation];
    if (q.type === 'multiple-choice') parts.push(...q.choices);
    if (q.type === 'typed') parts.push(...q.answers);
    if (q.type === 'ordering') parts.push(...q.items);
    if (q.type === 'matching') parts.push(...q.pairs.flatMap((p) => [p.left, p.right]));
    texts.push({ place: q.id, text: parts.join('\n') });
  }
  return texts;
}

/** Words that look misspelt, compared with the source pages (none when the pack has no source). */
async function checkWords(
  ctx: StepContext,
  facts: Fact[],
  lessons: Lesson[],
  questions: Question[],
): Promise<WordIssue[]> {
  if (!ctx.pack.has('source')) return [];
  const files = (await readdir(ctx.pack.path('source'))).filter((f) => /^p\d+\.json$/.test(f));
  const pages = await Promise.all(
    files.map(async (f) => {
      const page = JSON.parse(await readFile(ctx.pack.path('source', f), 'utf8')) as {
        text?: string;
        figures?: { description?: string; caption?: string }[];
      };
      const figures = (page.figures ?? []).map((g) => `${g.description ?? ''} ${g.caption ?? ''}`);
      return [page.text ?? '', ...figures].join('\n');
    }),
  );
  if (pages.length === 0) return [];
  return wordCheck(pages.join('\n'), packTexts(facts, lessons, questions), ctx.manifest.title);
}
