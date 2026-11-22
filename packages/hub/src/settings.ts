import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { configDir } from '@game-learning/protocol/discovery';
import { z } from 'zod';

/**
 * Player settings, editable without touching code:
 *   %APPDATA%\game-learning\settings.json (see configDir() for other systems)
 * Every field is optional; missing fields use the defaults below.
 */
export const Settings = z.object({
  /** Content pack folder to study. */
  packDir: z.string().optional(),
  /** Seconds between two questions after deaths. */
  cooldownSeconds: z.number().min(0).max(3600).default(30),
  /** In-game currency (Geo in Hollow Knight) for a right answer, when the game supports it. */
  currencyReward: z.number().int().min(0).max(1000).default(50),
  /** Give rewards inside the game. When false, only XP in the companion. */
  rewardsInGame: z.boolean().default(true),
  /**
   * When to show the small XP badge: "always", "with-questions" (only while a question is on
   * screen) or "never". Ctrl+Shift+H hides or shows it at any time.
   */
  xpBadge: z.enum(['always', 'with-questions', 'never']).default('always'),
  /** Read questions aloud when the pack has audio files. */
  voice: z.boolean().default(true),
  /** Size of the question card text: 1 = normal, 1.5 = 50% bigger. */
  textScale: z.number().min(0.5).max(3).default(1),
});
export type Settings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: Settings = Settings.parse({});

export function settingsFile(): string {
  return join(configDir(), 'settings.json');
}

/**
 * Reads the settings file. A missing file gives the defaults (and is created, so players can find
 * and edit it). An invalid file is reported through `log` and the defaults are used: a typo must
 * never stop a play session.
 */
export function loadSettings(
  file: string = settingsFile(),
  log: (message: string) => void = () => {},
): Settings {
  if (!existsSync(file)) {
    try {
      mkdirSync(dirname(file), { recursive: true });
      const { packDir: _ignored, ...visible } = DEFAULT_SETTINGS;
      writeFileSync(file, `${JSON.stringify(visible, null, 2)}\n`);
      log(`settings: created ${file} with the defaults`);
    } catch {
      // Read-only folder: fine, defaults still apply.
    }
    return DEFAULT_SETTINGS;
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    log(`settings: ${file} is not valid JSON (${String(error)}); using the defaults`);
    return DEFAULT_SETTINGS;
  }
  const result = Settings.safeParse(data);
  if (!result.success) {
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      log(`settings: ${file} must be a JSON object; using the defaults`);
      return DEFAULT_SETTINGS;
    }
    const raw = data as Record<string, unknown>;
    const recovered: Record<string, unknown> = {};
    for (const key of Object.keys(Settings.shape) as Array<keyof Settings>) {
      const fieldResult = Settings.shape[key].safeParse(raw[key]);
      if (fieldResult.success) {
        if (fieldResult.data !== undefined) {
          recovered[key] = fieldResult.data;
        }
      } else {
        if (DEFAULT_SETTINGS[key] !== undefined) {
          recovered[key] = DEFAULT_SETTINGS[key];
        }
        log(
          `settings: ${file} invalid "${key}", using default (${JSON.stringify(DEFAULT_SETTINGS[key])})`,
        );
      }
    }
    return recovered as Settings;
  }
  return result.data;
}
