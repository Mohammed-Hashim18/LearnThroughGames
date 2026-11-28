/**
 * Rewards that fit the moment: what a right answer earns depends on why the question was asked.
 * After a death it helps the player get going again, before a boss it helps in the fight, at a
 * bench it stays small (resting already heals), and a streak of right answers adds a little extra.
 *
 * The rules are data: a table from the question's reason (a standard event name) to a reward
 * list, built from the settings (ADR 0008). Effects a game did not announce are skipped by the
 * engine, so the same table works for every game.
 */

/** One in-game reward for a right answer. */
export interface RewardItem {
  /** Effect name, e.g. "currency.grant" or "hollow-knight:soul.grant". */
  name: string;
  amount: number;
  /**
   * The parameter the game reads the amount from (default "amount"), e.g. "masks" for
   * "hollow-knight:lifeblood".
   */
  param?: string;
  /** Not grown by the knowledge bonus (already full, or a count that must stay small). */
  fixed?: boolean;
  /**
   * A line the screens say when the game confirms this reward ("Back on your feet with full
   * soul!"). A key in the locale files (companion.rewardLines); screens without it say the
   * usual "Here you go".
   */
  line?: string;
}

/** Reasons (event names) that have their own rewards. */
export const MOMENTS = {
  death: 'player.died',
  boss: 'boss.started',
  bench: 'player.rested',
} as const;

/** Hollow Knight's effects (other games announce their own; the engine skips unknown ones). */
export const HK_EFFECTS = {
  soul: 'hollow-knight:soul.grant',
  shield: 'hollow-knight:shield',
  lifeblood: 'hollow-knight:lifeblood',
} as const;

/** Soul for "full soul": the game caps it at the vessel's size (less while the shade has soul). */
export const FULL_SOUL = 99;
/** One spell's worth of soul. */
export const SPELL_SOUL = 33;
/** Seconds of shield as a companion power after any right answer. */
export const POWER_SHIELD_SECONDS = 5;
/** Seconds of shield before a boss (the start of the fight). */
export const BOSS_SHIELD_SECONDS = 8;
/** Most Lifeblood masks one streak can give. */
export const MAX_LIFEBLOOD_MASKS = 3;

export interface MomentRewardSettings {
  /** Geo (currency) for a right answer at any other moment. */
  currency: number;
  /** Give rewards inside the game at all (false: XP only). */
  rewardsInGame: boolean;
  /** The companion's powers: soul, shield and Lifeblood. Off: every moment gives Geo only. */
  companionPowers: boolean;
  /** After a death: "respawn" (full soul + half the Geo) or "standard" (like any question). */
  onDeath: 'respawn' | 'standard';
  /** Before a boss: "shield" (a shield for the start of the fight + soul + half the Geo) or "standard". */
  beforeBoss: 'shield' | 'standard';
  /** At a bench: "calm" (XP and half the Geo, no powers: resting heals) or "standard". */
  atBench: 'calm' | 'standard';
  /** Every N right answers in a row add Lifeblood (0 = off). */
  streakLifeblood: number;
  /** Lifeblood masks per streak (1 to 3). */
  lifebloodMasks: number;
}

export const DEFAULT_MOMENT_REWARDS: MomentRewardSettings = {
  currency: 50,
  rewardsInGame: true,
  companionPowers: true,
  onDeath: 'respawn',
  beforeBoss: 'shield',
  atBench: 'calm',
  streakLifeblood: 5,
  lifebloodMasks: 1,
};

/** The reward tables, ready for the engine (RewardRules without xp and knowledge bonus). */
export interface MomentRewardTable {
  /** Rewards at moments without their own rules (timer, new area, warm-up, study break…). */
  effects: RewardItem[];
  /** Rewards by reason; each list replaces `effects` for that reason. */
  moments: Record<string, RewardItem[]>;
  /** Added every `every` right answers in a row (absent: off). */
  streak?: { every: number; effects: RewardItem[] };
}

/**
 * Builds the reward table from the settings. The rule: a moment's reward swaps half the Geo for
 * something that fits the moment.
 *
 * | moment        | reward                                                           |
 * | ------------- | ---------------------------------------------------------------- |
 * | after a death | half the Geo + full soul ("Back on your feet with full soul!")   |
 * | before a boss | half the Geo + 8 s shield ("A shield for the fight!") + a spell of soul |
 * | at a bench    | half the Geo (resting already heals; XP as always)               |
 * | streak of N   | + Lifeblood masks ("Lifeblood for your streak!"), on top of the moment's reward |
 * | other         | the Geo + a spell of soul + 5 s shield (as before)                |
 *
 * Without the companion's powers there is no soul, shield or Lifeblood, so death and boss give the
 * full Geo like any other question (a bench stays calm). Without rewards in the game: nothing.
 */
export function momentRewardTable(settings: Partial<MomentRewardSettings> = {}): MomentRewardTable {
  const s = { ...DEFAULT_MOMENT_REWARDS, ...settings };
  if (!s.rewardsInGame) return { effects: [], moments: {} };
  const geo = (amount: number): RewardItem[] =>
    amount > 0 ? [{ name: 'currency.grant', amount }] : [];
  const half = Math.round(s.currency / 2);
  const powers = s.companionPowers;
  const standard: RewardItem[] = [
    ...geo(s.currency),
    ...(powers
      ? [
          { name: HK_EFFECTS.soul, amount: SPELL_SOUL },
          { name: HK_EFFECTS.shield, amount: POWER_SHIELD_SECONDS },
        ]
      : []),
  ];
  const moments: Record<string, RewardItem[]> = {};
  if (s.onDeath === 'respawn' && powers) {
    moments[MOMENTS.death] = [
      ...geo(half),
      { name: HK_EFFECTS.soul, amount: FULL_SOUL, fixed: true, line: 'respawn' },
    ];
  }
  if (s.beforeBoss === 'shield' && powers) {
    moments[MOMENTS.boss] = [
      ...geo(half),
      { name: HK_EFFECTS.shield, amount: BOSS_SHIELD_SECONDS, line: 'boss' },
      { name: HK_EFFECTS.soul, amount: SPELL_SOUL },
    ];
  }
  if (s.atBench === 'calm') moments[MOMENTS.bench] = geo(half);
  const masks = Math.min(Math.max(Math.round(s.lifebloodMasks), 1), MAX_LIFEBLOOD_MASKS);
  const every = Math.max(Math.round(s.streakLifeblood), 0);
  return {
    effects: standard,
    moments,
    ...(powers && every > 0
      ? {
          streak: {
            every,
            effects: [
              {
                name: HK_EFFECTS.lifeblood,
                amount: masks,
                param: 'masks',
                fixed: true,
                line: 'streak',
              },
            ],
          },
        }
      : {}),
  };
}

/** The rewards for a question asked for this reason, when the answer would make this streak. */
export function rewardsFor(
  table: Pick<MomentRewardTable, 'effects'> & Partial<Omit<MomentRewardTable, 'effects'>>,
  reason: string,
  streakIfRight: number,
): RewardItem[] {
  const base = table.moments?.[reason] ?? table.effects;
  const streak = table.streak;
  const streakBonus =
    streak && streak.every > 0 && streakIfRight > 0 && streakIfRight % streak.every === 0
      ? streak.effects
      : [];
  return [...base, ...streakBonus];
}
