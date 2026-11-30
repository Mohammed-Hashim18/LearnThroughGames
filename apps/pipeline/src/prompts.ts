import type { Fact, Question, SourcePage } from '@game-learning/content';

// Prompts are in English so every contributor can read them; outputs are in the pack language.

export const READ_SYSTEM = `You transcribe pages of a school textbook exactly.
- Copy every word of the printed text, in reading order, in the book's own language and spelling. Do not translate, summarize, fix or add anything.
- Keep Arabic diacritics (tashkeel) where they are printed.
- Use Markdown: "#"/"##" for headings, lists for numbered items, Markdown tables for tables. Mark exercise blanks as "____".
- Ignore watermarks, website addresses, running headers/footers and page numbers.
- For every picture, diagram or table that carries information, add an entry to "figures": describe what it shows and what a student should learn from it, in the book's language. Include its caption if printed.
- Return one entry per page, in the order given.`;

export const FACTS_SYSTEM = `You build a complete knowledge ledger from a textbook lesson.
List EVERY piece of knowledge a student is expected to learn from these pages, including knowledge that only appears in pictures, tables, captions, activities and their expected answers.
Rules:
- One atomic, self-contained statement per fact, written in the book's language, understandable without the page.
- Stay strictly faithful to the book. Never add knowledge the book does not state or clearly show.
- Do not merge two ideas into one fact; do not split one idea into many.
- "core" = the lesson's main ideas a test would ask about; "supporting" = examples, details, vocabulary.
- Give the printed page number(s) where each fact appears.
- Order the facts as they appear in the lesson.`;

export const REWORK_SYSTEM = `You are an expert primary-school teacher and learning designer.
Rewrite a textbook lesson so a child understands it and remembers it, in the same language as the book (simple Modern Standard Arabic for Arabic books).

Non-negotiable:
1. Teach EVERY fact in the facts list. In each section, list in "factIds" the ids of the facts that section teaches. Every fact id must appear at least once.
2. Do not add new scientific facts beyond the book. Analogies, everyday examples and memory tricks are welcome, but present them clearly as comparisons ("it is like…"), never as new facts.
3. Do not change any fact or make it wrong while simplifying.

How to make it learnable:
- Open with a "hook": a question or situation from the child's daily life (home, school, market, farm, family in Yemen) that makes them curious.
- One idea per section. Short sentences. Explain new words the first time they appear. Add tashkeel to new or hard words.
- Go from concrete to abstract: what the child can see or touch first, then the idea.
- Use "picture-this" sections to help the child imagine something vividly.
- Use "remember" sections for memory tricks: a short rhyme, a comparison, a pattern, a mnemonic.
- "did-you-know" sections may only use facts from the list.
- "try-it" sections: a short, safe activity or thinking task from the book, or a simple equivalent with no new facts.
- End with a "summary" of 3-6 short bullet points covering the core facts.
- "keyWords": the lesson's important terms with a child-friendly meaning.
- Body text is Markdown. Speak directly to the child, warmly.`;

export const VERIFY_SYSTEM = `You check a reworked children's lesson against the original textbook pages.
Report every place where the reworked lesson:
- "contradicts-source": says something the book contradicts;
- "not-in-source": states a new scientific fact the book does not contain (clearly marked analogies, everyday examples and memory tricks are allowed and are NOT issues);
- "oversimplified-wrong": simplifies so much that it becomes wrong;
- "unclear": could confuse a child about a fact.
The facts ledger lists the facts of the whole unit. A statement that matches a fact anywhere in the ledger, including another lesson of the unit, is NOT "not-in-source".
Quote the exact lesson text. "high" severity = a child would learn something wrong; "low" = wording to improve.
If the lesson is faithful, return an empty list. Write "problem" in the lesson's language.`;

export const REVIEW_SYSTEM = `You check quiz questions for children against a list of facts. The marked answer is the answer key.
Report every question where:
- "wrong-answer": the marked answer is wrong according to the facts;
- "several-right": more than one choice is correct according to the facts;
- "not-answerable": the facts do not contain what is needed to answer it;
- "confusing": the wording could mislead a child who knows the facts.
"high" severity = a child would learn something false or be marked wrong for a right answer; "low" = wording to improve.
If all questions are fine, return an empty list. Write "problem" in the questions' language.`;

export const QUESTIONS_SYSTEM = `You write short quiz questions for a child who studied the lesson, to be shown inside a video game.
- Write in the lesson's language. Keep each question under 20 words; the child reads it quickly between game moments.
- Cover EVERY fact at least once; core facts get 2-3 questions in different forms.
- Mostly "multiple-choice" (3-4 choices, exactly one correct) and "true-false". Where they fit, also:
  - "typed": the answer is one or two words the child should be able to write (a key term, a name). Put every acceptable spelling in "accepted".
  - "ordering": the facts describe steps or a sequence (a process, stages of growth). Put 3-6 short items in "items" in the RIGHT order.
  - "matching": several terms each have a meaning, use or example. Put 3-5 pairs in "pairs" (left = term, right = its partner). Every left and every right must be different.
  At most about a third of the questions should be of these three types; never force them.
- Wrong choices must be believable: other real terms from the lesson or common mistakes a child makes, never silly or obviously absurd options (no "air", "water only" for a body part). They should be clearly wrong only to someone who learned the lesson.
- Ask about understanding, not only word-for-word recall.
- Use only knowledge from the facts list. Do not use "all of the above"/"none of the above".
- "explanation": one or two kind sentences that teach the right answer; never shame the child.
- "whyReason": WHY the right answer is right, in one short sentence from the facts that says more than the question and answer (a cause, a rule, a use). "whyWrong": 2 believable wrong reasons a child might think, clearly wrong to someone who learned the lesson. The game sometimes asks "Why is that?" after a right answer. Leave both empty when there is no real reason (a name, a date, a plain definition).
- difficulty: 1 easy, 2 medium, 3 harder.
- "factIds": the facts each question tests.`;

export const TIPS_SYSTEM = `You write memory tips for a child who just answered a quiz question WRONG, shown inside a video game.
A memory tip helps the child remember the RIGHT answer next time. It is not the explanation (the child already sees that); it is a little trick to make the answer stick:
- a mnemonic (first letters, a short rhyme or a rhythm),
- a vivid comparison with something from the child's daily life ("it is like…"),
- a pattern, a link between words, or a picture to imagine.
Rules:
- Write in the questions' language (simple Modern Standard Arabic for Arabic). At most 25 words, one or two short sentences.
- The tip must lead to the answer marked as right, and must agree with the facts. Never add a new scientific fact; comparisons must be clearly comparisons.
- Never mention choice numbers, letters or positions (the choices are shuffled), and do not just repeat the question.
- Kind and encouraging, never shaming. Do not say "wrong" or "you made a mistake".
- If you cannot find a tip that is both correct and genuinely helpful for a question, leave its tip empty. A missing tip is better than a weak or confusing one.
Return one entry per question, with its id.`;

export const TIPS_CHECK_SYSTEM = `You check memory tips written for children's quiz questions, against the facts. The marked answer is the answer key.
For each tip decide "keep" or "drop". Drop a tip when it:
- states something false or not supported by the facts (clearly marked comparisons are fine),
- points to a wrong answer, or would not help remember the marked right answer,
- is confusing, too long (more than about 25 words), mentions choice numbers or positions, or is unkind,
- is written in another language than the question.
Be strict: when in doubt, drop. Write "reason" in English, briefly.`;

/** Questions with their answer key and their tip, for the tips check. */
export function tipsAsText(questions: Question[]): string {
  return questions
    .filter((q) => q.tip)
    .map((q) => `${questionsAsText([q])}\n  tip: ${q.tip}`)
    .join('\n');
}

export function pagesAsText(pages: SourcePage[]): string {
  return pages
    .map((p) => {
      const figures = p.figures
        .map((f) => `- [figure] ${f.description}${f.caption ? ` (caption: ${f.caption})` : ''}`)
        .join('\n');
      return `### Page ${p.page}\n${p.text}${figures ? `\n\nFigures:\n${figures}` : ''}`;
    })
    .join('\n\n');
}

export function factsAsText(facts: Fact[]): string {
  return facts
    .map((f) => `- ${f.id} [${f.importance}, ${f.kind}, p.${f.pages.join(',')}]: ${f.statement}`)
    .join('\n');
}

/** Questions with their answer key marked, for the `review` step. */
export function questionsAsText(questions: Question[]): string {
  return questions
    .map((q) => {
      const head = `- ${q.id} [facts: ${q.factIds.join(', ')}] ${q.prompt}`;
      switch (q.type) {
        case 'true-false':
          return `${head}\n  answer key: ${q.answer ? 'true' : 'false'}`;
        case 'typed':
          return `${head}\n  accepted answers: ${q.answers.join(' | ')}`;
        case 'ordering':
          return `${head}\n  right order: ${q.items.join(' → ')}`;
        case 'matching':
          return `${head}\n${q.pairs.map((p) => `  ${p.left} ↔ ${p.right}`).join('\n')}`;
        default: {
          // multiple-choice
          const choices = q.choices.map((c, i) => `  ${i === q.answerIndex ? '(✓)' : '( )'} ${c}`);
          return [head, ...choices].join('\n');
        }
      }
    })
    .join('\n');
}

/** The unit's facts, this lesson first, so a checker knows what the whole unit teaches. */
export function unitFactsAsText(facts: Fact[], lessonId: string): string {
  const own = facts.filter((f) => f.lessonId === lessonId);
  const others = facts.filter((f) => f.lessonId !== lessonId);
  return [
    `### This lesson (${lessonId})`,
    factsAsText(own),
    ...(others.length ? ['', '### Other lessons of the same unit', factsAsText(others)] : []),
  ].join('\n');
}
