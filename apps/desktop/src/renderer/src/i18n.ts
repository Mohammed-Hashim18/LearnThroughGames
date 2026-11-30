import { messages, isRtl as rtl } from '@game-learning/locales';

// UI text (from @game-learning/locales). The question itself comes in the pack's language;
// the frame around it follows it.
export type StringKey = keyof ReturnType<typeof messages>['overlay'];

export function t(language: string, key: StringKey | string): string {
  return (messages(language).overlay as Record<string, string>)[key] ?? key;
}

export function reasonText(language: string, reason: string): string {
  if (reason === 'player.died') return t(language, 'died');
  if (reason === 'player.rested') return t(language, 'rested');
  if (reason === 'player.recovered') return t(language, 'recovered');
  if (reason === 'area.entered') return t(language, 'area');
  if (reason === 'boss.started') return t(language, 'boss');
  if (reason === 'timer') return t(language, 'timer');
  if (reason === 'warm-up') return t(language, 'warmUp');
  if (reason === 'homework') return t(language, 'homework');
  if (reason === 'study-break') return t(language, 'study-break');
  if (reason === 'why') return t(language, 'why');
  if (reason === 'boss-breather') return t(language, 'bossBreather');
  if (reason === 'race') return t(language, 'raceQuestion');
  if (reason === 'race.defend') return t(language, 'raceDefend');
  return t(language, 'generic');
}

export const isRtl = rtl;
export { messages };
