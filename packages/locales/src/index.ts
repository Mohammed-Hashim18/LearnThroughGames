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
  return Object.hasOwn(LOCALES, base) ? (base as Lang) : 'en';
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
