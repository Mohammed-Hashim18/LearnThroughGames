#!/usr/bin/env -S npx tsx
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import {
  GeminiProvider,
  geminiKeysFromEnv,
  type LlmProvider,
  SawtakProvider,
  type TtsProvider,
} from '@game-learning/providers';
import { Command } from 'commander';
import { laddersFromEnv, type StepContext } from './context.ts';
import { audio } from './steps/audio.ts';
import { balance } from './steps/balance.ts';
import { check } from './steps/check.ts';
import { facts } from './steps/facts.ts';
import { questions } from './steps/questions.ts';
import { read } from './steps/read.ts';
import { review } from './steps/review.ts';
import { rework } from './steps/rework.ts';
import { tips } from './steps/tips.ts';
import { verify } from './steps/verify.ts';

// `all` runs them in this order. `audio` needs a text-to-speech model; `balance` and `check` are offline.
// `review` checks questions after they exist (and after `balance`, so it sees the final order).
// `tips` writes a memory tip per question (shown after a wrong answer), checked by a second model.
const STEPS = {
  read,
  facts,
  rework,
  verify,
  questions,
  balance,
  review,
  tips,
  audio,
  check,
} as const;
type StepName = keyof typeof STEPS;

loadEnv();

/** Shared Gemini connection (see gemini() below), created on first use. */
let geminiInstance: GeminiProvider | undefined;
/** Shared voice provider (see voiceProvider() below), created on first use. */
let voiceInstance: TtsProvider | undefined;

const program = new Command()
  .name('gl-pipeline')
  .description(
    'Turn a book into a content pack: read → facts → rework → verify → questions → balance → review → tips → audio → check',
  )
  .argument('<step>', `one of: ${Object.keys(STEPS).join(', ')}, all`)
  .requiredOption('-p, --pack <dir>', 'content pack folder (contains pack.json)')
  .option('-u, --unit <id>', 'only this unit')
  .option('-m, --model <name>', 'use only this model (default: strong-to-weak ladders)')
  .option('-f, --force', 'redo steps even if their output exists', false)
  .action(
    async (step: string, opts: { pack: string; unit?: string; model?: string; force: boolean }) => {
      const names: StepName[] =
        step === 'all' ? (Object.keys(STEPS) as StepName[]) : [assertStep(step)];
      const log = (message: string) =>
        console.log(`[${new Date().toLocaleTimeString()}] ${message}`);
      // pnpm runs scripts inside the package folder; resolve the path from where the user typed it.
      const pack = new Pack(resolve(process.env.INIT_CWD ?? process.cwd(), opts.pack));
      const manifest = await pack.manifest();
      const ctx: StepContext = {
        pack,
        manifest,
        llm: lazyLlm(() => gemini(log)),
        tts: {
          id: 'lazy',
          speak: (text, o) => voiceProvider(log, manifest.language).speak(text, o),
        },
        models: opts.model ? { hard: [opts.model], easy: [opts.model] } : laddersFromEnv(),
        force: opts.force,
        log,
        ...(opts.unit ? { unit: opts.unit } : {}),
      };
      log(`pack "${ctx.manifest.title}"`);
      log(`models (hard): ${ctx.models.hard.join(' → ')}`);
      log(`models (easy): ${ctx.models.easy.join(' → ')}`);
      for (const name of names) await STEPS[name](ctx);
    },
  );

await program.parseAsync();

function assertStep(step: string): StepName {
  if (step in STEPS) return step as StepName;
  throw new Error(`Unknown step "${step}". Use one of: ${Object.keys(STEPS).join(', ')}, all`);
}

/** Loads the repo-root .env (secrets stay out of the shell history and out of git). */
function loadEnv() {
  for (let dir = process.cwd(), i = 0; i < 5; i++, dir = resolve(dir, '..')) {
    const file = resolve(dir, '.env');
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
  }
}

/** One Gemini connection for text and speech, created on first use. */
function gemini(log: (message: string) => void): GeminiProvider {
  geminiInstance ??= new GeminiProvider({
    apiKeys: geminiKeysFromEnv(),
    model: 'gemini-3.5-flash', // only used when a step gives no ladder
    // Remember busy / exhausted models between steps (each step is a new process).
    statusFile: join(homedir(), '.game-learning', 'model-status.json'),
    log,
    ...(process.env.GL_TTS_MODEL ? { ttsModel: process.env.GL_TTS_MODEL } : {}),
    ...(process.env.GL_VOICE ? { voice: process.env.GL_VOICE } : {}),
  });
  return geminiInstance;
}

/**
 * Voice for the audio step, by pack language: Arabic packs use Sawtak Arabi when
 * SAWTAK_API_KEY and SAWTAK_VOICE are set (Arabic-first voices, paid credit); everything else
 * uses Gemini text-to-speech (free tier; good in English).
 */
function voiceProvider(log: (message: string) => void, language: string): TtsProvider {
  if (!voiceInstance) {
    const key = process.env.SAWTAK_API_KEY;
    const voice = process.env.SAWTAK_VOICE;
    const arabic = language.split('-')[0] === 'ar';
    voiceInstance =
      arabic && key && voice ? new SawtakProvider({ apiKey: key, voice, log }) : gemini(log);
    log(`audio: voice by ${voiceInstance.id}`);
  }
  return voiceInstance;
}

/** Creates the AI provider on first use, so offline steps (check) work without an API key. */
function lazyLlm(create: () => LlmProvider): LlmProvider {
  let instance: LlmProvider | undefined;
  const get = () => {
    instance ??= create();
    return instance;
  };
  return {
    id: 'lazy',
    get lastModel() {
      return instance?.lastModel;
    },
    generateText: (req) => get().generateText(req),
    generateJson: (req) => get().generateJson(req),
  };
}
