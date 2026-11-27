/** In-game rewards this little game can apply (names follow the protocol's standard effects). */
export const EFFECTS = {
  coins: 'currency.grant',
  heart: 'health.restore',
  /** Our own effect: a few seconds of shield (like the companion's power in Hollow Knight). */
  shield: 'web-demo:shield',
} as const;

/** The game side: applies a reward and says whether it worked. */
export interface EffectTarget {
  applyEffect(name: string, amount: number): 'applied' | 'rejected' | 'failed';
}
