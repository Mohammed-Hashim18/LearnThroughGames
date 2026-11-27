/**
 * Canned Gemini answers for "make your own pack", so tests need no key and no network. Used by
 * the unit tests (a mocked fetch) and the Playwright smoke test (a mocked route).
 *
 * The questions include two broken ones (dropped by the schemas) and one the review flags as
 * wrong (dropped after the check): 10 written → 8 valid → 7 kept.
 */

export const NOTES =
  'The water cycle. The Sun heats water in the sea and it becomes vapour (evaporation). The vapour cools into clouds (condensation). Rain falls (precipitation).';

export const FACTS_AND_LESSON = {
  title: 'The water cycle',
  subject: 'Science',
  facts: [
    {
      statement: 'The Sun heats water and it turns into vapour: evaporation.',
      kind: 'process',
      importance: 'core',
    },
    {
      statement: 'Vapour cools and forms clouds: condensation.',
      kind: 'process',
      importance: 'core',
    },
    {
      statement: 'Water falls from clouds as rain, snow or hail: precipitation.',
      kind: 'process',
      importance: 'core',
    },
    {
      statement: 'Water flows back to the sea or into the ground: collection.',
      kind: 'process',
      importance: 'supporting',
    },
    { statement: 'Plants give off vapour: transpiration.', kind: 'fact', importance: 'supporting' },
    // Not a valid fact (unknown kind): dropped.
    { statement: 'Broken fact', kind: 'opinion', importance: 'core' },
  ],
  lesson: {
    title: 'Where does rain come from?',
    sections: [
      {
        kind: 'hook',
        title: 'A puddle disappears',
        body: 'Where does a puddle go on a sunny day?',
        factNumbers: [1],
      },
      {
        kind: 'explain',
        title: 'Up and down',
        body: 'The Sun lifts water up as **vapour**; it cools into clouds and falls as rain.',
        factNumbers: [1, 2, 3],
      },
      {
        kind: 'summary',
        title: 'Summary',
        body: '- Evaporation\n- Condensation\n- Precipitation\n- Collection',
        factNumbers: [1, 2, 3, 4],
      },
    ],
    keyWords: [{ term: 'vapour', meaning: 'water as a gas' }],
  },
};

const draft = {
  choices: [] as string[],
  answerIndex: -1,
  trueFalseAnswer: false,
  accepted: [] as string[],
  items: [] as string[],
  pairs: [] as { left: string; right: string }[],
  difficulty: 1,
};

export const QUESTIONS = {
  questions: [
    {
      ...draft,
      type: 'true-false',
      factIds: ['n-f01'],
      prompt: 'The Sun turns sea water into vapour.',
      trueFalseAnswer: true,
      explanation: 'Yes: that is evaporation.',
    },
    {
      ...draft,
      type: 'multiple-choice',
      factIds: ['n-f02'],
      prompt: 'What forms when vapour cools?',
      choices: ['Clouds', 'Groundwater', 'Hail stones', 'Salt'],
      answerIndex: 0,
      explanation: 'Cooling vapour forms clouds.',
    },
    {
      ...draft,
      type: 'multiple-choice',
      factIds: ['n-f03'],
      prompt: 'What is water falling from clouds called?',
      choices: ['Precipitation', 'Evaporation', 'Condensation'],
      answerIndex: 0,
      explanation: 'Rain, snow and hail are precipitation.',
    },
    {
      ...draft,
      type: 'multiple-choice',
      factIds: ['n-f05'],
      prompt: 'What do plants give off from their leaves?',
      choices: ['Vapour', 'Hail', 'Salt water', 'Clouds'],
      answerIndex: 0,
      explanation: 'Plants give off vapour: transpiration.',
    },
    {
      ...draft,
      type: 'typed',
      factIds: ['n-f01'],
      prompt: 'Water turning into vapour is called…',
      accepted: ['evaporation'],
      explanation: 'It is evaporation.',
    },
    {
      ...draft,
      type: 'ordering',
      factIds: ['n-f01', 'n-f02', 'n-f03'],
      prompt: 'Put the water cycle in order.',
      items: ['Evaporation', 'Condensation', 'Precipitation'],
      explanation: 'Up as vapour, clouds, then rain.',
    },
    {
      ...draft,
      type: 'matching',
      factIds: ['n-f01', 'n-f02', 'n-f03'],
      prompt: 'Match each step with what happens.',
      pairs: [
        { left: 'Evaporation', right: 'Water becomes vapour' },
        { left: 'Condensation', right: 'Vapour forms clouds' },
        { left: 'Precipitation', right: 'Rain falls' },
      ],
      explanation: 'Each step has its own name.',
    },
    {
      ...draft,
      type: 'true-false',
      factIds: ['n-f04'],
      prompt: 'Rain water can soak into the ground.',
      trueFalseAnswer: true,
      explanation: 'Yes: part of it becomes groundwater.',
    },
    // Broken: the answer index is outside the choices.
    {
      ...draft,
      type: 'multiple-choice',
      factIds: ['n-f02'],
      prompt: 'BROKEN multiple choice',
      choices: ['a', 'b', 'c'],
      answerIndex: 7,
      explanation: '…',
    },
    // Broken: matching needs at least three pairs.
    {
      ...draft,
      type: 'matching',
      factIds: ['n-f01'],
      prompt: 'BROKEN matching',
      pairs: [{ left: 'a', right: 'b' }],
      explanation: '…',
    },
  ],
};

/** The review flags the 8th valid question ("Rain water can soak…", id n-q08) as wrong. */
export const REVIEW = {
  issues: [
    {
      questionId: 'n-q08',
      problem: 'The facts say it flows back to the sea or into the ground.',
      kind: 'wrong-answer',
      severity: 'high',
    },
    {
      questionId: 'n-q02',
      problem: 'Could be clearer.',
      kind: 'confusing',
      severity: 'low',
    },
  ],
};

export const KEPT_PROMPTS = QUESTIONS.questions
  .slice(0, 7)
  .map((q) => q.prompt)
  .filter((p) => !p.startsWith('BROKEN'));

/** A generateContent answer that carries `value` as its JSON text. */
export const geminiAnswer = (value: unknown) => ({
  candidates: [
    { content: { role: 'model', parts: [{ text: JSON.stringify(value) }] }, finishReason: 'STOP' },
  ],
});

/** Which call a request body is (by its system instruction), and the canned answer for it. */
export function cannedAnswer(body: string): unknown {
  const request = JSON.parse(body) as { systemInstruction?: { parts?: { text?: string }[] } };
  const system = request.systemInstruction?.parts?.[0]?.text ?? '';
  if (system.includes('knowledge ledger')) return geminiAnswer(FACTS_AND_LESSON);
  if (system.includes('You check quiz questions')) return geminiAnswer(REVIEW);
  if (system.includes('You write short quiz questions')) return geminiAnswer(QUESTIONS);
  throw new Error('unexpected Gemini request');
}
