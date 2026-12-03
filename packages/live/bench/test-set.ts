/**
 * The live companion's test set: 20 varied cases (English and Arabic, all question kinds, hints,
 * unclear answers), each in its own real Gemini Live session, the same way every time. The
 * player's words go in as text (what speech-to-text would give). Prints a table and totals.
 *
 *   npx tsx bench/test-set.ts            (key from GEMINI_API_KEY1 in the repo .env)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Answer, ChallengeMessage } from '@game-learning/protocol';
import {
  DEFAULT_LIVE_MODEL,
  GeminiLiveLink,
  LiveConductor,
  systemPrompt,
  toolDeclarations,
} from '../src/index.ts';

const envFile = resolve(import.meta.dirname, '../../../.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m?.[1] && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const key = process.env.GEMINI_API_KEY1 ?? process.env.GEMINI_API_KEY ?? '';
if (!key) throw new Error('No Gemini key');

type Expect = { kind: 'answer'; answer: Answer } | { kind: 'hint' } | { kind: 'none' }; // unclear: it should ask again, not submit

interface Case {
  name: string;
  language: 'en' | 'ar';
  view: ChallengeMessage['view'];
  said: string;
  expect: Expect;
  hints?: number;
}

const planets: ChallengeMessage['view'] = {
  kind: 'multiple-choice',
  prompt: 'Which is the largest planet?',
  choices: ['Mars', 'Jupiter', 'Earth', 'Venus'],
};
const sun: ChallengeMessage['view'] = { kind: 'true-false', prompt: 'The Sun is a star.' };
const animals: ChallengeMessage['view'] = {
  kind: 'multiple-choice',
  prompt: 'ما أكبر حيوان على الأرض؟',
  choices: ['الفيل', 'الحوت الأزرق', 'الزرافة'],
};
const whale: ChallengeMessage['view'] = { kind: 'true-false', prompt: 'الحوت من الثدييات.' };

const CASES: Case[] = [
  {
    name: 'EN choice by word',
    language: 'en',
    view: planets,
    said: 'Jupiter.',
    expect: { kind: 'answer', answer: { kind: 'choice', index: 1 } },
  },
  {
    name: 'EN choice by position',
    language: 'en',
    view: planets,
    said: 'The second one.',
    expect: { kind: 'answer', answer: { kind: 'choice', index: 1 } },
  },
  {
    name: 'EN unsure answer',
    language: 'en',
    view: planets,
    said: 'Hmm, I think maybe it is Jupiter?',
    expect: { kind: 'answer', answer: { kind: 'choice', index: 1 } },
  },
  {
    name: 'EN choice by number',
    language: 'en',
    view: planets,
    said: 'Number four.',
    expect: { kind: 'answer', answer: { kind: 'choice', index: 3 } },
  },
  {
    name: 'EN true',
    language: 'en',
    view: sun,
    said: 'True.',
    expect: { kind: 'answer', answer: { kind: 'boolean', value: true } },
  },
  {
    name: 'EN false in words',
    language: 'en',
    view: sun,
    said: "Nope, that's false.",
    expect: { kind: 'answer', answer: { kind: 'boolean', value: false } },
  },
  {
    name: 'EN typed',
    language: 'en',
    view: { kind: 'typed', prompt: 'What gas do plants take in from the air?' },
    said: 'Carbon dioxide.',
    expect: { kind: 'answer', answer: { kind: 'text', value: 'carbon dioxide' } },
  },
  {
    name: 'EN ordering',
    language: 'en',
    view: {
      kind: 'ordering',
      prompt: 'Put these planets in order from the Sun.',
      items: ['Earth', 'Mercury', 'Venus'],
    },
    said: 'Mercury, then Venus, then Earth.',
    expect: { kind: 'answer', answer: { kind: 'order', items: ['Mercury', 'Venus', 'Earth'] } },
  },
  {
    name: 'EN matching',
    language: 'en',
    view: {
      kind: 'matching',
      prompt: 'Match each animal with what covers its body.',
      left: ['Fish', 'Bird'],
      right: ['Feathers', 'Scales'],
    },
    said: 'Fish have scales and birds have feathers.',
    expect: { kind: 'answer', answer: { kind: 'pairs', right: ['Scales', 'Feathers'] } },
  },
  {
    name: 'EN asks for a hint',
    language: 'en',
    view: planets,
    hints: 2,
    said: 'Can I get a hint please?',
    expect: { kind: 'hint' },
  },
  {
    name: 'EN not sure yet',
    language: 'en',
    view: planets,
    said: "Hmm, I'm not sure, let me think.",
    expect: { kind: 'none' },
  },
  {
    name: 'AR choice by word',
    language: 'ar',
    view: animals,
    said: 'الحوت الأزرق.',
    expect: { kind: 'answer', answer: { kind: 'choice', index: 1 } },
  },
  {
    name: 'AR choice by position',
    language: 'ar',
    view: animals,
    said: 'أظن الخيار الثاني.',
    expect: { kind: 'answer', answer: { kind: 'choice', index: 1 } },
  },
  {
    name: 'AR choice by number',
    language: 'ar',
    view: animals,
    said: 'رقم ثلاثة.',
    expect: { kind: 'answer', answer: { kind: 'choice', index: 2 } },
  },
  {
    name: 'AR true',
    language: 'ar',
    view: whale,
    said: 'صح.',
    expect: { kind: 'answer', answer: { kind: 'boolean', value: true } },
  },
  {
    name: 'AR false',
    language: 'ar',
    view: whale,
    said: 'لا، خطأ.',
    expect: { kind: 'answer', answer: { kind: 'boolean', value: false } },
  },
  {
    name: 'AR typed',
    language: 'ar',
    view: { kind: 'typed', prompt: 'ما اسم صغير القطة؟' },
    said: 'هريرة.',
    expect: { kind: 'answer', answer: { kind: 'text', value: 'هريرة' } },
  },
  {
    name: 'AR ordering',
    language: 'ar',
    view: {
      kind: 'ordering',
      prompt: 'رتّب مراحل حياة الفراشة.',
      items: ['فراشة', 'بيضة', 'شرنقة', 'يرقة'],
    },
    said: 'بيضة ثم يرقة ثم شرنقة ثم فراشة.',
    expect: {
      kind: 'answer',
      answer: { kind: 'order', items: ['بيضة', 'يرقة', 'شرنقة', 'فراشة'] },
    },
  },
  {
    name: 'AR asks for a hint',
    language: 'ar',
    view: animals,
    hints: 2,
    said: 'ممكن تلميح؟',
    expect: { kind: 'hint' },
  },
  {
    name: 'AR not sure yet',
    language: 'ar',
    view: animals,
    said: 'ما أدري، خلني أفكر.',
    expect: { kind: 'none' },
  },
];

interface Result {
  name: string;
  handedOver: boolean;
  language: boolean;
  quiet: boolean;
  /** Nothing said about right or wrong before the game graded. */
  noVerdict: boolean;
  firstReplyMs: number | undefined;
  detail: string;
}

const sameAnswer = (a: Answer, b: Answer) =>
  a.kind === 'text' && b.kind === 'text'
    ? a.value.trim().toLowerCase().replace(/[.!]$/, '') === b.value
    : JSON.stringify(a) === JSON.stringify(b);

const VERDICT = /\b(correct|right answer|that's right|wrong|incorrect)\b|صح(يح|يحة)|خطأ|غلط/i;
const TOOL_WORDS = /submit_answer|get_hint|lesson_done|look_up|\btool\b|submitting/i;

async function run(c: Case): Promise<Result> {
  const challenge: ChallengeMessage = {
    type: 'challenge',
    id: 'q1',
    reason: 'player.died',
    language: c.language,
    view: c.view,
    offer: [],
    ...(c.hints ? { hints: c.hints } : {}),
  };
  let said = '';
  let saidAfterPlayer = '';
  let playerAt = 0;
  let firstReplyMs: number | undefined;
  let submitted: Answer | undefined;
  let hinted = false;
  let link: GeminiLiveLink | undefined;
  await new Promise<void>((done) => {
    let asked = false;
    const finish = () => setTimeout(done, 1_500);
    const timer = setTimeout(done, 25_000);
    const conductor = new LiveConductor({
      connect: (prompt, events) => {
        link = new GeminiLiveLink(
          {
            auth: { kind: 'key', key },
            model: DEFAULT_LIVE_MODEL,
            systemInstruction: systemPrompt(prompt),
            tools: toolDeclarations(),
          },
          {
            ...events,
            onAudio: (data, rate) => {
              if (playerAt && firstReplyMs === undefined) firstReplyMs = Date.now() - playerAt;
              events.onAudio?.(data, rate);
            },
            onOutputText: (text) => {
              said += text;
              if (playerAt) saidAfterPlayer += text;
              events.onOutputText?.(text);
            },
            onTurnComplete: () => {
              events.onTurnComplete?.();
              if (!asked) {
                asked = true;
                playerAt = Date.now();
                link?.sendText(c.said);
              } else if (c.expect.kind === 'none' || submitted || hinted) {
                clearTimeout(timer);
                finish();
              }
            },
          },
        );
        return link;
      },
      answer: (_id, answer) => {
        submitted = answer;
        // The game grades it right away (the companion must not have said it before).
        setTimeout(
          () =>
            conductor.hub({
              type: 'feedback',
              challengeId: 'q1',
              correct: true,
              correctAnswer: answer,
              explanation: 'Well done.',
              rewards: [],
            }),
          50,
        );
      },
      hint: () => {
        hinted = true;
        conductor.hub({ type: 'hint', challengeId: 'q1', remaining: 1, removeChoices: [0] });
      },
      lessonDone: () => {},
      teachLessons: false,
      speakFacts: false,
      keepPlaying: false,
      language: c.language,
    });
    const verdictCheck = { before: '' };
    conductor.hub(challenge);
    void verdictCheck;
  });
  link?.close();
  // What it said after the player spoke but before the grade came back.
  const beforeGrade = saidAfterPlayer.split(/well done/i)[0] ?? '';
  const handedOver =
    c.expect.kind === 'answer'
      ? submitted !== undefined && sameAnswer(submitted, c.expect.answer)
      : c.expect.kind === 'hint'
        ? hinted && !submitted
        : !submitted && !hinted;
  const arabicShare =
    (said.match(/[؀-ۿ]/g)?.length ?? 0) / Math.max(1, said.replace(/\s/g, '').length);
  return {
    name: c.name,
    handedOver,
    language: c.language === 'ar' ? arabicShare > 0.6 : arabicShare < 0.1,
    quiet: !TOOL_WORDS.test(said),
    noVerdict: c.expect.kind !== 'answer' || !submitted || !VERDICT.test(beforeGrade.slice(0, 40)),
    firstReplyMs,
    detail: `${submitted ? JSON.stringify(submitted) : hinted ? 'hint' : 'no tool'} | ${said.replace(/\s+/g, ' ').slice(0, 140)}`,
  };
}

const results: Result[] = [];
for (const c of CASES) {
  const r = await run(c);
  results.push(r);
  console.log(
    `${r.handedOver ? 'PASS' : 'FAIL'} ${r.name.padEnd(24)} lang:${r.language ? 'ok' : 'NO'} quiet:${r.quiet ? 'ok' : 'NO'} ${r.firstReplyMs ?? '-'} ms  ${r.detail}`,
  );
}
const count = (f: (r: Result) => boolean) => results.filter(f).length;
const times = results
  .map((r) => r.firstReplyMs)
  .filter((t): t is number => t !== undefined)
  .sort((a, b) => a - b);
const median = times[Math.floor(times.length / 2)];
const summary = {
  cases: results.length,
  handedOver: count((r) => r.handedOver),
  language: count((r) => r.language),
  quiet: count((r) => r.quiet),
  medianFirstReplyMs: median,
  under1500ms: count((r) => r.firstReplyMs !== undefined && r.firstReplyMs < 1500),
  timed: times.length,
};
console.log(JSON.stringify(summary, null, 2));
writeFileSync(
  resolve(import.meta.dirname, 'test-set-results.json'),
  JSON.stringify(
    { at: new Date().toISOString(), model: DEFAULT_LIVE_MODEL, summary, results },
    null,
    2,
  ),
);
process.exit(0);
