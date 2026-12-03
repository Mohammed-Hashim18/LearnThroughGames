/**
 * Speed test for live voice (talking-tutor study, step 1).
 *
 * Streams a spoken answer to a Gemini Live model at real-time pace, the way a microphone would,
 * then measures how long after the player stops talking the model:
 *   - calls the `submit_answer` tool (the engine grades, not the AI),
 *   - starts talking back (first audio chunk).
 *
 * Test sentences are made once with Gemini text-to-speech and cached.
 *
 *   pnpm --filter @game-learning/providers exec tsx bench/live-latency.ts [model ...]
 *
 * Needs GEMINI_API_KEY1 in the repo .env. Output audio is saved next to the cache so you can
 * listen to how the replies sound.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EndSensitivity, GoogleGenAI, type LiveServerMessage, Modality, Type } from '@google/genai';
import { GeminiProvider, geminiKeysFromEnv } from '../src/index.ts';
import { pcmToWav } from '../src/wav.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const outDir = join(root, 'private', 'voice-live-bench');
mkdirSync(outDir, { recursive: true });

// Load the repo .env (no extra dependency).
const envFile = join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const keys = geminiKeysFromEnv();
if (keys.length === 0) throw new Error('No GEMINI_API_KEY in .env');

const IN_RATE = 16000;
const OUT_RATE = 24000;
const CHUNK_MS = 40;

interface Case {
  id: string;
  lang: 'en' | 'ar';
  /** What the player says. */
  say: string;
  question: string;
  choices: string[];
  correct: number;
}

const CASES: Case[] = [
  {
    id: 'en-answer',
    lang: 'en',
    say: "Hmm, I think it's the heart.",
    question: 'Which organ pumps blood around the body?',
    choices: ['The lungs', 'The heart', 'The liver', 'The stomach'],
    correct: 1,
  },
  {
    id: 'ar-answer',
    lang: 'ar',
    say: 'أظن إنه القلب.',
    question: 'ما العضو الذي يضخ الدم في الجسم؟',
    choices: ['الرئتان', 'القلب', 'الكبد', 'المعدة'],
    correct: 1,
  },
  {
    id: 'en-why',
    lang: 'en',
    say: "Wait, I don't get it. Why does the heart do that?",
    question: 'Which organ pumps blood around the body?',
    choices: ['The lungs', 'The heart', 'The liver', 'The stomach'],
    correct: 1,
  },
];

function systemPrompt(c: Case): string {
  const list = c.choices.map((t, i) => `${i + 1}. ${t}`).join('\n');
  return [
    'You are a small, friendly study companion inside a video game. The player is playing while you talk.',
    'Keep every reply short: one or two spoken sentences. Speak naturally, like a friend.',
    `Reply in ${c.lang === 'ar' ? 'Arabic' : 'English'}, the language the player uses.`,
    'Only talk about the current question and its facts.',
    '',
    `Current question: ${c.question}`,
    `Choices:\n${list}`,
    `Fact: the heart is a muscle that pumps blood through the body; the lungs take in air.`,
    '',
    'When the player gives an answer, call submit_answer with the choice number right away, before speaking.',
    'Do not say whether it is right until you get the tool result. Then react in one short sentence.',
    'If the player asks a question instead of answering, explain briefly and ask them to answer.',
  ].join('\n');
}

/** Linear resample of 16-bit mono PCM. Good enough for a speech test. */
function resample(pcm: Int16Array, from: number, to: number): Int16Array {
  const out = new Int16Array(Math.floor((pcm.length * to) / from));
  for (let i = 0; i < out.length; i++) {
    const pos = (i * from) / to;
    const j = Math.floor(pos);
    const f = pos - j;
    out[i] = (pcm[j] ?? 0) * (1 - f) + (pcm[j + 1] ?? pcm[j] ?? 0) * f;
  }
  return out;
}

function wavToPcm16(wav: Uint8Array): { pcm: Int16Array; rate: number } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let rate = 24000;
  let off = 12;
  while (off < wav.length - 8) {
    const id = String.fromCharCode(...wav.subarray(off, off + 4));
    const size = view.getUint32(off + 4, true);
    if (id === 'fmt ') rate = view.getUint32(off + 12, true);
    if (id === 'data') {
      const bytes = wav.slice(off + 8, off + 8 + size);
      return { pcm: new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2)), rate };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error('No data chunk in WAV');
}

async function utterance(c: Case): Promise<Int16Array> {
  const file = join(outDir, `say-${c.id}.wav`);
  if (!existsSync(file)) {
    const tts = new GeminiProvider({ apiKeys: keys, model: 'gemini-3.5-flash' });
    const audio = await tts.speak(c.say, { voice: c.lang === 'ar' ? 'Charon' : 'Puck' });
    writeFileSync(file, audio.data);
  }
  const { pcm, rate } = wavToPcm16(new Uint8Array(readFileSync(file)));
  return resample(pcm, rate, IN_RATE);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Result {
  model: string;
  case: string;
  heard?: string;
  toolMs?: number;
  toolChoice?: number;
  firstAudioMs?: number;
  replyText?: string;
  error?: string;
}

async function runOne(model: string, c: Case, speech: Int16Array): Promise<Result> {
  // The SDK default API version gives 404 for Live; v1beta works.
  const ai = new GoogleGenAI({ apiKey: keys[0], httpOptions: { apiVersion: 'v1beta' } });
  const result: Result = { model, case: c.id };
  const outPcm: Buffer[] = [];
  let speechEnd = 0;
  let heard = '';
  let reply = '';
  let done: () => void = () => {};
  const finished = new Promise<void>((r) => {
    done = r;
  });
  let session: Awaited<ReturnType<typeof ai.live.connect>> | undefined;

  const onMessage = (msg: LiveServerMessage) => {
    const now = performance.now();
    if (msg.toolCall?.functionCalls?.length) {
      for (const call of msg.toolCall.functionCalls) {
        if (result.toolMs === undefined && speechEnd) result.toolMs = Math.round(now - speechEnd);
        const choice = Number((call.args as { choice?: number })?.choice);
        result.toolChoice = choice;
        session?.sendToolResponse({
          functionResponses: [
            {
              id: call.id,
              name: call.name,
              response: {
                correct: choice === c.correct + 1,
                rightAnswer: c.choices[c.correct],
              },
            },
          ],
        });
      }
    }
    const sc = msg.serverContent;
    if (sc?.inputTranscription?.text) heard += sc.inputTranscription.text;
    if (sc?.outputTranscription?.text) reply += sc.outputTranscription.text;
    for (const part of sc?.modelTurn?.parts ?? []) {
      if (part.inlineData?.data) {
        if (result.firstAudioMs === undefined && speechEnd)
          result.firstAudioMs = Math.round(now - speechEnd);
        outPcm.push(Buffer.from(part.inlineData.data, 'base64'));
      }
    }
    if (sc?.turnComplete && result.firstAudioMs !== undefined) done();
  };

  try {
    session = await ai.live.connect({
      model,
      config: {
        responseModalities: [Modality.AUDIO],
        systemInstruction: systemPrompt(c),
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        // SILENCE_MS: how long the player must be quiet before the model answers (server default
        // when unset). Shorter = faster replies, but it may cut in on a pause mid-sentence.
        ...(process.env.SILENCE_MS
          ? {
              realtimeInputConfig: {
                automaticActivityDetection: {
                  endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
                  silenceDurationMs: Number(process.env.SILENCE_MS),
                },
              },
            }
          : {}),
        tools: [
          {
            functionDeclarations: [
              {
                name: 'submit_answer',
                description: "Submit the player's spoken answer for grading by the game.",
                parameters: {
                  type: Type.OBJECT,
                  properties: { choice: { type: Type.INTEGER, description: 'Choice number, 1-4' } },
                  required: ['choice'],
                },
              },
            ],
          },
        ],
      },
      callbacks: {
        onmessage: onMessage,
        onerror: (e) => {
          result.error = String((e as ErrorEvent).message ?? e);
          done();
        },
        onclose: (e) => {
          if (result.firstAudioMs === undefined && !result.error)
            result.error = `closed: ${e.reason || e.code}`;
          done();
        },
      },
    });

    // Stream speech at real-time pace, then silence (a live mic keeps sending).
    const per = (IN_RATE * CHUNK_MS) / 1000;
    const send = (chunk: Int16Array) =>
      session?.sendRealtimeInput({
        audio: {
          data: Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('base64'),
          mimeType: `audio/pcm;rate=${IN_RATE}`,
        },
      });
    const t0 = performance.now();
    for (let i = 0; i < speech.length; i += per) {
      send(speech.subarray(i, i + per));
      const due = t0 + ((i + per) / IN_RATE) * 1000;
      await sleep(Math.max(0, due - performance.now()));
    }
    speechEnd = performance.now();
    const silence = new Int16Array(per);
    const stopAt = speechEnd + 15000;
    while (result.firstAudioMs === undefined && !result.error && performance.now() < stopAt) {
      send(silence);
      await sleep(CHUNK_MS);
    }
    await Promise.race([finished, sleep(8000)]);
  } catch (e) {
    result.error = e instanceof Error ? e.message : String(e);
  } finally {
    session?.close();
  }
  result.heard = heard.trim();
  result.replyText = reply.trim();
  if (outPcm.length) {
    const pcm = new Uint8Array(Buffer.concat(outPcm));
    writeFileSync(
      join(outDir, `reply-${model.replace(/[^\w.-]/g, '_')}-${c.id}.wav`),
      pcmToWav(pcm, OUT_RATE),
    );
  }
  return result;
}

const models =
  process.argv.slice(2).length > 0
    ? process.argv.slice(2)
    : ['gemini-3.8-live', 'gemini-3.1-flash-live-preview', 'gemini-2.5-flash-native-audio-latest'];
const ROUNDS = Number(process.env.ROUNDS ?? 2);

const speeches = new Map<string, Int16Array>();
for (const c of CASES) speeches.set(c.id, await utterance(c));

const results: Result[] = [];
for (const model of models) {
  for (let round = 0; round < ROUNDS; round++) {
    for (const c of CASES) {
      const r = await runOne(model, c, speeches.get(c.id) as Int16Array);
      results.push(r);
      console.log(JSON.stringify(r));
    }
  }
}
writeFileSync(
  join(outDir, `results-${process.env.SILENCE_MS ?? 'default'}-${Date.now()}.json`),
  JSON.stringify(results, null, 2),
);

console.log('\nmodel | case | tool ms | first audio ms (median of rounds) | errors');
for (const model of models) {
  for (const c of CASES) {
    const rs = results.filter((r) => r.model === model && r.case === c.id);
    const med = (xs: number[]) =>
      xs.length ? xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN;
    const tool = med(rs.flatMap((r) => (r.toolMs === undefined ? [] : [r.toolMs])));
    const audio = med(rs.flatMap((r) => (r.firstAudioMs === undefined ? [] : [r.firstAudioMs])));
    const errs = rs.filter((r) => r.error).length;
    console.log(`${model} | ${c.id} | ${tool} | ${audio} | ${errs}`);
  }
}
