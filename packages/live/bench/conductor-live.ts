/**
 * End-to-end check of the live companion against the real Gemini Live, without the app:
 * a fake hub opens a question, the conductor connects with a short-lived token (like the app),
 * a recorded answer is streamed like a microphone, and the fake hub grades it.
 *
 *   pnpm --filter @game-learning/live exec tsx bench/conductor-live.ts [en|ar|why|lesson]
 *
 * Needs GEMINI_API_KEY1 in the repo .env and the sentences from
 * packages/providers/bench/live-latency.ts (private/voice-live-bench/say-*.wav).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Answer, ChallengeMessage, HubToClient } from '@game-learning/protocol';
import { pcm16ToBase64 } from '../src/audio.ts';
import { LiveConductor } from '../src/conductor.ts';
import { DEFAULT_LIVE_MODEL, GeminiLiveLink } from '../src/gemini-live.ts';
import { systemPrompt } from '../src/prompt.ts';
import { mintLiveToken } from '../src/token.ts';
import { toolDeclarations } from '../src/tools.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
for (const line of readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m?.[1] && m[2] !== undefined && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const apiKey = process.env.GEMINI_API_KEY1 ?? '';
const model = process.env.LIVE_MODEL ?? DEFAULT_LIVE_MODEL;
const scenario = process.argv[2] ?? 'en';

function wav16k(file: string): Int16Array {
  const wav = new Uint8Array(readFileSync(file));
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let off = 12;
  let rate = 24000;
  while (off < wav.length - 8) {
    const id = String.fromCharCode(...wav.subarray(off, off + 4));
    const size = view.getUint32(off + 4, true);
    if (id === 'fmt ') rate = view.getUint32(off + 12, true);
    if (id === 'data') {
      const src = new Int16Array(wav.slice(off + 8, off + 8 + size).buffer);
      const out = new Int16Array(Math.floor((src.length * 16000) / rate));
      for (let i = 0; i < out.length; i++) out[i] = src[Math.floor((i * rate) / 16000)] ?? 0;
      return out;
    }
    off += 8 + size + (size % 2);
  }
  throw new Error('bad wav');
}

const ar = scenario === 'ar';
const question: ChallengeMessage = {
  type: 'challenge',
  id: 'q1',
  reason: 'player.died',
  language: ar ? 'ar' : 'en',
  view: {
    kind: 'multiple-choice',
    prompt: ar ? 'ما العضو الذي يضخ الدم في الجسم؟' : 'Which organ pumps blood around the body?',
    choices: ar
      ? ['الرئتان', 'القلب', 'الكبد', 'المعدة']
      : ['The lungs', 'The heart', 'The liver', 'The stomach'],
  },
  hints: 1,
  offer: [{ kind: 'xp', name: 'xp', amount: 10 }],
};

const t0 = performance.now();
const at = () => `${((performance.now() - t0) / 1000).toFixed(2)}s`;
let speechEnd = 0;
let said = '';
const log = (s: string) => console.log(`${at()} ${s}`);

const answers: Answer[] = [];
let lessonDone = false;
let firstAudioAfterSpeech = -1;
let audioChunks = 0;
const conductor: LiveConductor = new LiveConductor({
  connect: async (prompt, events) => {
    const token = await mintLiveToken({ apiKey, model });
    log(`token minted; prompt language ${prompt.language}`);
    return new GeminiLiveLink(
      {
        auth: { kind: 'token', token: token.token },
        model,
        systemInstruction: systemPrompt(prompt),
        tools: toolDeclarations(),
      },
      events,
    );
  },
  answer: (id, answer) => {
    answers.push(answer);
    log(`HUB got answer ${JSON.stringify(answer)}`);
    const correct = answer.kind === 'choice' && answer.index === 1;
    setTimeout(
      () =>
        conductor.hub({
          type: 'feedback',
          challengeId: id,
          correct,
          correctAnswer: { kind: 'choice', index: 1 },
          explanation: ar ? 'القلب عضلة تضخ الدم.' : 'The heart is a muscle that pumps blood.',
          rewards: correct ? [{ kind: 'xp', name: 'xp', amount: 10 }] : [],
        }),
      20,
    );
  },
  hint: (id) => {
    log('HUB got hint request');
    setTimeout(
      () => conductor.hub({ type: 'hint', challengeId: id, removeChoices: [3], remaining: 0 }),
      20,
    );
  },
  lessonDone: () => {
    lessonDone = true;
    log('HUB got lesson done');
  },
  teachLessons: true,
  speakFacts: false,
  keepPlaying: false,
  media: {
    onAudio: () => {
      audioChunks++;
      if (speechEnd && firstAudioAfterSpeech < 0) {
        firstAudioAfterSpeech = performance.now() - speechEnd;
        log(`first reply audio ${Math.round(firstAudioAfterSpeech)} ms after the player stopped`);
      }
    },
    onInterrupted: () => log('interrupted'),
  },
  onState: (s) => {
    if (s.said !== said && s.said) said = s.said;
  },
  log,
});

const state: HubToClient = {
  type: 'state',
  games: [{ integrationId: 'hk', gameName: 'Hollow Knight', effects: [], playing: true }],
  xp: 0,
  streak: 0,
  pack: { id: 'p', title: ar ? 'جسم الإنسان' : 'The human body', questions: 10 },
};
conductor.hub(state);

const waitFor = async (check: () => boolean, ms: number) => {
  const end = performance.now() + ms;
  while (!check() && performance.now() < end) await new Promise((r) => setTimeout(r, 50));
  return check();
};

async function stream(pcm: Int16Array) {
  const per = 640; // 40 ms
  const start = performance.now();
  for (let i = 0; i < pcm.length; i += per) {
    conductor.sendAudio(pcm16ToBase64(pcm.subarray(i, i + per)));
    await new Promise((r) =>
      setTimeout(r, Math.max(0, start + (i + per) / 16 - performance.now())),
    );
  }
  speechEnd = performance.now();
  firstAudioAfterSpeech = -1;
  log('player stopped talking');
  const silence = new Int16Array(per);
  const end = performance.now() + 8000;
  while (performance.now() < end && firstAudioAfterSpeech < 0) {
    conductor.sendAudio(pcm16ToBase64(silence));
    await new Promise((r) => setTimeout(r, 40));
  }
}

const turnDone = () => conductor.state.phase === 'ready' && audioChunks > 0;

if (scenario === 'lesson') {
  conductor.hub({
    type: 'lesson',
    id: 'L1',
    reason: 'player.rested',
    language: 'en',
    title: 'The heart',
    body: 'The heart is a muscle about the size of your fist. It beats about 100,000 times a day and pumps blood through blood vessels. Blood carries oxygen from the lungs to every part of the body.',
  });
} else {
  conductor.hub(question);
}
// The companion speaks first (asks the question / teaches).
await waitFor(() => audioChunks > 0, 15000);
log('companion started talking');
said = '';
await waitFor(turnDone, 30000);
log(`companion: ${conductor.state.said || said}`);
audioChunks = 0;

const sayFile = (id: string) => join(root, 'private', 'voice-live-bench', `say-${id}.wav`);
if (scenario === 'lesson') {
  // "I'm ready" is not recorded; tell the model as text.
  conductor.hub(question); // not yet: wait for lesson_done in a real run
} else {
  const file = sayFile(
    scenario === 'ar' ? 'ar-answer' : scenario === 'why' ? 'en-why' : 'en-answer',
  );
  if (!existsSync(file)) throw new Error(`Run the latency bench first to make ${file}`);
  await stream(wav16k(file));
  if (scenario !== 'why') await waitFor(() => answers.length > 0, 8000);
  await new Promise((r) => setTimeout(r, 300));
  await waitFor(turnDone, 15000);
  log(`companion: ${conductor.state.said}`);
}
console.log(
  `\nRESULT scenario=${scenario} answers=${JSON.stringify(answers)} lessonDone=${lessonDone} firstAudioMs=${Math.round(firstAudioAfterSpeech)}`,
);
conductor.dispose();
process.exit(0);
