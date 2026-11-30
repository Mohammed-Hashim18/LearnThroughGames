import ar from './ar.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };

/**
 * Player-facing text, one JSON file per language (issue #74). English is the reference: every
 * other language has exactly the same keys (a test checks it). To add a language, copy en.json,
 * translate the values, and add it to LOCALES. Placeholders look like {name}.
 */
export type Messages = typeof en;
export type Lang = 'ar' | 'en';

export const LOCALES: Record<Lang, Messages> = { ar, en };

/** The supported language for a BCP 47 tag ("ar-YE" → "ar"); English when unknown. */
export function langOf(language: string): Lang {
  const base = language.toLowerCase().split('-')[0] ?? '';
  return base in LOCALES ? (base as Lang) : 'en';
}

/** All text for a language. */
export function messages(language: string): Messages {
  return LOCALES[langOf(language)];
}

/** Fills {name} placeholders; unknown ones stay as they are. */
export function format(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

/** Languages written right to left. */
export const isRtl = (language: string): boolean => /^(ar|fa|he|ur)\b/i.test(language);

/**
 * What the companion says when a reward arrives in the game: the moment's own line when it has
 * one ("Back on your feet with full soul!"), otherwise "Here you go: 25 Geo!".
 */
export function rewardLine(
  language: string,
  reward: { name: string; amount: number; line?: string | undefined },
): string {
  const text = messages(language);
  const own = reward.line
    ? (text.companion.rewardLines as Record<string, string>)[reward.line]
    : undefined;
  if (own) return own;
  const name = (text.overlay as Record<string, string>)[reward.name] ?? reward.name;
  return format(text.companion.reward, { amount: reward.amount, name });
}
