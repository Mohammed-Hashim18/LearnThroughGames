import type { Question } from '@game-learning/content';
import { z } from 'zod';
import { audienceText, type StepContext, selectedUnits } from '../context.ts';
import {
  questionsAsText,
  TIPS_CHECK_SYSTEM,
  TIPS_SYSTEM,
  tipsAsText,
  unitFactsAsText,
} from '../prompts.ts';

/** Tips longer than this are dropped without asking (the prompt asks for 25 words at most). */
export const MAX_TIP_WORDS = 30;

const TipDrafts = z.object({
  tips: z.array(
    z.object({
      questionId: z.string(),
      tip: z.string().describe('The memory tip, or "" when there is no good one'),
    }),
  ),
});

const TipVerdicts = z.object({
  verdicts: z.array(
    z.object({
      questionId: z.string(),
      keep: z.boolean(),
      reason: z.string(),
    }),
  ),
});

/**
 * Step: a memory tip for each question (a mnemonic, a vivid comparison, a little trick), shown
 * after a wrong answer so the right answer sticks. One call per lesson writes the tips; a second
 * call, on another model when the ladder has one, checks them against the facts and drops the
 * wrong, confusing or unhelpful ones. Lessons whose questions all have a tip are skipped
 * unless --force.
 */
export async function tips(ctx: StepContext): Promise<void> {
  if (!ctx.pack.has('questions.json')) return;
  const facts = await ctx.pack.readFacts();
  let questions = await ctx.pack.readQuestions();
  let written = 0;
  let kept = 0;

  for (const unit of selectedUnits(ctx)) {
    const unitFacts = facts.filter((f) => f.unitId === unit.id);
    for (const source of unit.lessons) {
      const lessonQuestions = questions.filter((q) => q.id.startsWith(`${source.id}-`));
      const todo = ctx.force ? lessonQuestions : lessonQuestions.filter((q) => !q.tip);
      if (todo.length === 0) continue;

      const factsText = unitFactsAsText(unitFacts, source.id);
      const drafts = await ctx.llm.generateJson({
        models: ctx.models.hard,
        system: TIPS_SYSTEM,
        schema: TipDrafts,
        temperature: 0.6,
        parts: [
          {
            text: [
              `Audience: ${audienceText(ctx.manifest)}.`,
              '## Facts',
              factsText,
              '',
              '## Questions',
              questionsAsText(todo),
            ].join('\n'),
          },
        ],
      });
      const writer = ctx.llm.lastModel;
      const proposed = proposedTips(todo, drafts.tips);
      written += proposed.size;

      let approved = new Map<string, string>();
      if (proposed.size > 0) {
        const withTips = todo
          .filter((q) => proposed.has(q.id))
          .map((q) => ({ ...q, tip: proposed.get(q.id) }));
        const check = await ctx.llm.generateJson({
          models: checkerLadder(ctx.models.hard, writer),
          system: TIPS_CHECK_SYSTEM,
          schema: TipVerdicts,
          temperature: 0,
          parts: [
            { text: ['## Facts', factsText, '', '## Tips', tipsAsText(withTips)].join('\n') },
          ],
        });
        approved = approvedTips(proposed, check.verdicts, (id, reason) =>
          ctx.log(`tips: dropped the tip of ${id}: ${reason}`),
        );
      }
      kept += approved.size;
      questions = withNewTips(questions, todo, approved);
      await ctx.pack.writeQuestions(questions);
      ctx.log(
        `tips: ${source.id} → ${proposed.size} written, ${approved.size} kept${writer ? ` (by ${writer}, checked by ${ctx.llm.lastModel})` : ''}`,
      );
    }
  }
  ctx.log(`tips: ${written} written, ${kept} kept after the check`);
}

/** The usable drafts by question id: known questions only, not empty, not too long. */
export function proposedTips(
  questions: Question[],
  drafts: { questionId: string; tip: string }[],
): Map<string, string> {
  const known = new Set(questions.map((q) => q.id));
  const result = new Map<string, string>();
  for (const draft of drafts) {
    const tip = draft.tip.trim().replace(/\s+/g, ' ');
    if (!known.has(draft.questionId) || !tip) continue;
    if (wordCount(tip) > MAX_TIP_WORDS) continue;
    result.set(draft.questionId, tip);
  }
  return result;
}

/** Only the tips the checker explicitly kept: no verdict counts as "drop". */
export function approvedTips(
  proposed: Map<string, string>,
  verdicts: { questionId: string; keep: boolean; reason: string }[],
  onDrop: (questionId: string, reason: string) => void = () => {},
): Map<string, string> {
  const keep = new Set(verdicts.filter((v) => v.keep).map((v) => v.questionId));
  const result = new Map<string, string>();
  for (const [id, tip] of proposed) {
    if (keep.has(id)) {
      result.set(id, tip);
    } else {
      onDrop(id, verdicts.find((v) => v.questionId === id)?.reason ?? 'not checked');
    }
  }
  return result;
}

/** Sets the approved tips on the questions that were worked on; their old tips are removed. */
export function withNewTips(
  questions: Question[],
  worked: Question[],
  approved: Map<string, string>,
): Question[] {
  const ids = new Set(worked.map((q) => q.id));
  return questions.map((q) => {
    if (!ids.has(q.id)) return q;
    const { tip: _old, ...rest } = q;
    const tip = approved.get(q.id);
    return (tip ? { ...rest, tip } : rest) as Question;
  });
}

/** The check runs on another model than the writer when the ladder has one (a second opinion). */
export function checkerLadder(ladder: string[], writer: string | undefined): string[] {
  const others = ladder.filter((m) => m !== writer);
  return others.length > 0 ? others : ladder;
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}
