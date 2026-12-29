import type { PackManifest } from '@game-learning/content';
import { Pack } from '@game-learning/content/fs';
import type { LlmProvider, TtsProvider } from '@game-learning/providers';

export interface StepContext {
  pack: Pack;
  manifest: PackManifest;
  llm: LlmProvider;
  /** Model ladders, strongest first: `hard` for reading, facts, rework, verify; `easy` for questions. */
  models: ModelLadders;
  /** Text-to-speech, for the audio step. */
  tts?: TtsProvider;
  /** Only process this unit id, if set. */
  unit?: string;
  /** Redo work even if the output already exists. */
  force: boolean;
  log: (message: string) => void;
}

export interface ModelLadders {
  hard: string[];
  easy: string[];
}

/** Strongest first. The weakest rung is gemini-3.5-flash-lite: big daily pool, less reliable. */
export const DEFAULT_LADDERS: ModelLadders = {
  hard: [
    'gemini-4-hydrogen',
    'gemini-pro-latest',
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
  ],
  easy: ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'],
};

/** Non-empty GL_MODELS_HARD / GL_MODELS_EASY lists override defaults; GL_MODEL forces one trimmed model. */
export function laddersFromEnv(env: NodeJS.ProcessEnv = process.env): ModelLadders {
  const list = (value: string | undefined) => {
    const models = value
      ?.split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    return models?.length ? models : undefined;
  };
  const model = env.GL_MODEL?.trim();
  if (model) return { hard: [model], easy: [model] };
  return {
    hard: list(env.GL_MODELS_HARD) ?? DEFAULT_LADDERS.hard,
    easy: list(env.GL_MODELS_EASY) ?? DEFAULT_LADDERS.easy,
  };
}

export function selectedUnits(ctx: StepContext) {
  const units = ctx.manifest.units.filter((u) => !ctx.unit || u.id === ctx.unit);
  if (units.length === 0) throw new Error(`No unit "${ctx.unit}" in pack.json`);
  return units;
}

export function range([from, to]: readonly [number, number]): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export function audienceText(m: PackManifest): string {
  const parts = [
    m.audience.grade ? `grade ${m.audience.grade} students` : 'students',
    m.audience.ageRange ? `aged ${m.audience.ageRange}` : '',
  ];
  // Name the language explicitly: weaker models otherwise copy the Arabic example in the prompts.
  return `${parts.filter(Boolean).join(' ')}, studying ${m.subject}. Write everything in ${languageName(m.language)} (language code "${m.language}"), never in another language`;
}

/** "en" → "English", "ar" → "Arabic"; falls back to the code. */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export { Pack };
