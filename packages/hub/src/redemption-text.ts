import { format, messages } from '@game-learning/locales';
import type { FeedbackMessage } from '@game-learning/protocol';

/** "+50 Geo · +10 XP" in the given language. */
export function rewardList(
  rewards: readonly { name: string; amount: number }[],
  language: string,
): string {
  const names = messages(language).overlay as Record<string, string>;
  return rewards.map((r) => `+${r.amount} ${names[r.name] ?? r.name}`).join(' · ');
}

/** "×2" with at most one decimal (1.5 stays 1.5). */
export const times = (multiplier: number) => String(Math.round(multiplier * 10) / 10);

/**
 * The redemption line for a feedback card: what the Shade holds after a wrong answer, or
 * "Redeemed!" after a right one (no in-game amount: that is only claimed once the game confirms
 * it, in the "reward" message). Undefined when the answer had nothing to do with a debt.
 */
export function redemptionLine(m: FeedbackMessage, language: string): string | undefined {
  const text = messages(language).overlay;
  if (m.held) {
    const template = m.held.multiplier === 2 ? text.heldDouble : text.heldTimes;
    return format(template, {
      reward: rewardList(m.held.rewards, language),
      times: times(m.held.multiplier),
    });
  }
  if (m.redeemed) {
    return `${text.redeemed} ${format(text.redeemedLine, { times: times(m.redeemed.multiplier) })}`;
  }
  return undefined;
}

/**
 * For games that draw the feedback card themselves (the Hollow Knight mod): the line goes into
 * the explanation they already show, so they need no change to show it.
 */
export function withRedemptionLine(m: FeedbackMessage, language: string): FeedbackMessage {
  const line = redemptionLine(m, language);
  if (!line) return m;
  return { ...m, explanation: m.explanation ? `${m.explanation}\n\n${line}` : line };
}
