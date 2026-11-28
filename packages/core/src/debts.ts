/**
 * Redemption, not loss: a wrong answer never takes anything away. It leaves a "debt" (like Hollow
 * Knight's Shade holding your Geo): the reward a right answer would have paid is held, and when
 * the player gets that same question right later they win it back, multiplied (default ×2).
 *
 * Pure functions over a plain list, so it can be saved in the progress file as it is, read by the
 * report, and shared by other features: a game event like "player.recovered" (beating the Shade)
 * can pick the debt made at a death (`reason`) and ask it again.
 */

/** A reward as offered with a question (same shape as ChallengeMessage.offer). */
export interface HeldReward {
  kind: 'xp' | 'effect';
  name: string;
  amount: number;
}

/** One missed question whose reward waits to be won back. */
export interface Debt {
  questionId: string;
  /** ISO time of the (first) wrong answer. A wrong answer again does not move it. */
  missedAt: string;
  /** What a right answer would have paid then (without hint halving). */
  heldReward: HeldReward[];
  /** Why the question was asked when it was missed, e.g. "player.died". */
  reason?: string;
}

/** The redemption settings (ADR 0008: every number is a setting). */
export interface RedemptionRules {
  /** A redeemed reward pays this many times what was held (default 2). */
  multiplier: number;
  /** Open debts kept at most; the oldest drops quietly (default 5). */
  maxDebts: number;
  /**
   * A missed question is not asked again for redemption sooner than this (default 10 minutes),
   * so winning it back takes remembering, not repeating what was just on screen.
   */
  minGapMs: number;
}

export const DEFAULT_REDEMPTION: RedemptionRules = {
  multiplier: 2,
  maxDebts: 5,
  minGapMs: 10 * 60_000,
};

/**
 * Adds a debt. Nothing stacks: a question that already has a debt keeps the one it has (same
 * held reward, same time). When there are more than `maxDebts`, the oldest ones drop. Debts have
 * no time limit; they stay until redeemed or pushed out by newer ones.
 */
export function holdDebt(ledger: readonly Debt[], debt: Debt, maxDebts: number): Debt[] {
  if (ledger.some((d) => d.questionId === debt.questionId)) return [...ledger];
  const held = debt.heldReward.filter((r) => r.amount > 0);
  if (held.length === 0 || maxDebts <= 0) return [...ledger];
  const next = [...ledger, { ...debt, heldReward: held }].sort((a, b) =>
    a.missedAt.localeCompare(b.missedAt),
  );
  return next.slice(Math.max(0, next.length - Math.floor(maxDebts)));
}

export function findDebt(ledger: readonly Debt[], questionId: string): Debt | undefined {
  return ledger.find((d) => d.questionId === questionId);
}

/** The ledger without this question's debt. */
export function clearDebt(ledger: readonly Debt[], questionId: string): Debt[] {
  return ledger.filter((d) => d.questionId !== questionId);
}

/**
 * Puts back part of a reward that could not be paid (the game was gone or refused it): it joins
 * the question's debt, or opens it again with its first time, so nothing is lost on the way.
 */
export function returnToDebt(
  ledger: readonly Debt[],
  debt: Debt,
  rewards: readonly HeldReward[],
  maxDebts: number,
): Debt[] {
  const open = findDebt(ledger, debt.questionId);
  if (!open) return holdDebt(ledger, { ...debt, heldReward: [...rewards] }, maxDebts);
  const heldReward = [...open.heldReward];
  for (const r of rewards) {
    if (!heldReward.some((h) => h.name === r.name)) heldReward.push(r);
  }
  return ledger.map((d) => (d === open ? { ...open, heldReward } : d));
}

/** What a held amount pays back: × the multiplier, halved after a hint (at least 1). */
export function redeemAmount(held: number, multiplier: number, hinted = false): number {
  const won = Math.max(1, Math.round(held * multiplier));
  return hinted ? Math.max(1, Math.round(won / 2)) : won;
}

/** True when enough time has passed since the miss to ask the question for redemption. */
export function redeemable(debt: Debt, now: Date, minGapMs: number): boolean {
  return now.getTime() - new Date(debt.missedAt).getTime() >= minGapMs;
}

/** The newest debt, optionally only ones made for a reason (e.g. "player.died" for the Shade). */
export function latestDebt(ledger: readonly Debt[], reason?: string): Debt | undefined {
  return [...ledger]
    .filter((d) => reason === undefined || d.reason === reason)
    .sort((a, b) => b.missedAt.localeCompare(a.missedAt))[0];
}

/** Keeps only well-formed debts (progress files are edited by hand sometimes). */
export function validDebts(raw: unknown): Debt[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (d): d is Debt =>
      typeof d === 'object' &&
      d !== null &&
      typeof d.questionId === 'string' &&
      typeof d.missedAt === 'string' &&
      Array.isArray(d.heldReward) &&
      d.heldReward.every(
        (r: unknown) =>
          typeof r === 'object' &&
          r !== null &&
          typeof (r as HeldReward).name === 'string' &&
          typeof (r as HeldReward).amount === 'number' &&
          ((r as HeldReward).kind === 'xp' || (r as HeldReward).kind === 'effect'),
      ),
  );
}
