import type { Question } from '@game-learning/content';
import { z } from 'zod';
import { balanceAnswers } from '../balance.ts';
import { audienceText, type StepContext, selectedUnits } from '../context.ts';
import { DraftQuestion, toQuestion } from '../draft-question.ts';
import { factsAsText, QUESTIONS_SYSTEM } from '../prompts.ts';
import { renderLesson } from '../render.ts';

/** Step 5: write questions for every fact, linked back to the facts (and so to the pages). */
export async function questions(ctx: StepContext): Promise<void> {
  const facts = await ctx.pack.readFacts();
  const existing = ctx.pack.has('questions.json') ? await ctx.pack.readQuestions() : [];
  let all = existing;
  for (const unit of selectedUnits(ctx)) {
    for (const source of unit.lessons) {
      const prefix = `${source.id}-q`;
      if (!ctx.force && existing.some((q) => q.id.startsWith(prefix))) continue;
      const lesson = await ctx.pack.readLesson(source.id);
      const lessonFacts = facts.filter((f) => f.lessonId === source.id);
      const result = await ctx.llm.generateJson({
        models: ctx.models.easy,
        system: QUESTIONS_SYSTEM,
        schema: z.object({ questions: z.array(DraftQuestion) }),
        temperature: 0.5,
        parts: [
          {
            text: [
              `Audience: ${audienceText(ctx.manifest)}.`,
              '## Facts',
              factsAsText(lessonFacts),
              '',
              '## The lesson the student studied',
              renderLesson(lesson, ctx.manifest.language),
            ].join('\n'),
          },
        ],
      });

      const known = new Set(lessonFacts.map((f) => f.id));
      const lessonQuestions: Question[] = [];
      for (const [i, q] of result.questions.entries()) {
        const parsed = toQuestion(q, `${prefix}${String(i + 1).padStart(2, '0')}`, known);
        if (parsed) lessonQuestions.push(parsed);
        else ctx.log(`questions: dropped an invalid question in ${source.id}: ${q.prompt}`);
      }

      const untested = lessonFacts.filter(
        (f) => !lessonQuestions.some((q) => q.factIds.includes(f.id)),
      );
      if (untested.length) {
        ctx.log(
          `questions: ${source.id} facts without a question: ${untested.map((f) => f.id).join(', ')}`,
        );
      }
      // Models put the right answer first too often; spread it over the positions.
      const balanced = balanceAnswers(lessonQuestions).questions;
      all = [...all.filter((q) => !q.id.startsWith(prefix)), ...balanced];
      await ctx.pack.writeQuestions(all);
      ctx.log(`questions: ${source.id} → ${lessonQuestions.length} questions`);
    }
  }
}
