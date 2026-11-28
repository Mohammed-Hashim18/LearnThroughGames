import { z } from 'zod';

/**
 * Study race room contract, version `race/1` (see docs/STUDY-RACE.md).
 *
 * Transport: one WebSocket per player to a room (a LAN host inside one player's hub, or the
 * online relay). Every message is a JSON object with a `type`. The first message a player sends
 * is `race.join`. The room never sees questions or answers, only counts and cards.
 *
 * Like messages.ts this file is a public contract: within race/1 only add optional fields and
 * new message types.
 */
export const RACE_PROTOCOL = 'race/1';

/** Most players in one room. */
export const RACE_MAX_PLAYERS = 4;

/** Room codes: 6 characters from an alphabet without look-alikes (no O/0, I/1/L, S/5, Z/2, B/8). */
export const RACE_CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';
export const RACE_CODE_LENGTH = 6;
export const RaceCode = z
  .string()
  .regex(new RegExp(`^[${RACE_CODE_ALPHABET}]{${RACE_CODE_LENGTH}}$`))
  .describe('Room code, 6 characters without look-alikes');

/** Upper-cases and drops spaces/dashes, so "acd-efg" works as a code. */
export function normalizeRaceCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, '');
}

const Id = z.string().min(1).max(64);
const EffectName = z.string().regex(/^([a-z0-9-]+:)?[a-z0-9-]+(\.[a-z0-9-]+)*$/);

// ─── Cards ─────────────────────────────────────────────────────────────────────

export const BoostKinds = ['geo', 'mask', 'soul', 'ward'] as const;
export const SabotageKinds = ['darkness', 'soul-drain', 'heavy-feet'] as const;
export const CardKind = z.enum([...BoostKinds, ...SabotageKinds]);
export type CardKind = z.infer<typeof CardKind>;

export const Card = z.object({ id: Id, kind: CardKind });
export type Card = z.infer<typeof Card>;

export function isSabotage(kind: CardKind): boolean {
  return (SabotageKinds as readonly string[]).includes(kind);
}

/**
 * The game effect each card asks for. `ward` has none (the room handles it). Sabotages never
 * kill, never touch saves, and last at most 15 seconds.
 */
export const CARD_EFFECTS: Record<
  CardKind,
  { name: string; params: Record<string, unknown> } | undefined
> = {
  geo: { name: 'currency.grant', params: { amount: 30 } },
  mask: { name: 'health.restore', params: { amount: 1 } },
  soul: { name: 'hollow-knight:soul.grant', params: { amount: 33 } },
  ward: undefined,
  darkness: { name: 'hollow-knight:darkness', params: { seconds: 10 } },
  'soul-drain': { name: 'hollow-knight:soul.drain', params: { amount: 33 } },
  'heavy-feet': { name: 'hollow-knight:slow', params: { seconds: 8, factor: 0.7 } },
};

// ─── Rules ─────────────────────────────────────────────────────────────────────

const rulesShape = {
  /** Right answers needed to win. */
  goal: z.number().int().min(1).max(200),
  /** Minutes until the race ends on time (most right answers wins). 0: no time limit. */
  timeLimitMinutes: z.number().int().min(0).max(180),
  /** Cards a hand can hold; a new card when the hand is full is lost. */
  handSize: z.number().int().min(1).max(5),
  /** Cards that can be dealt. */
  cards: z.array(CardKind).min(1),
  /** Seconds a player waits between two sabotages. */
  sabotageCooldownSeconds: z.number().int().min(0).max(600),
  /** A player can be targeted at most once per this many seconds, by anyone. */
  targetCooldownSeconds: z.number().int().min(0).max(600),
  /** The target gets a quick question; a right answer cancels the sabotage. */
  defendEnabled: z.boolean(),
  /** Seconds to answer the defend question. */
  defendSeconds: z.number().int().min(3).max(60),
  /** The last player gets 2 cards per right answer when far behind. */
  catchUp: z.boolean(),
  /** How many right answers behind the leader counts as "far behind". */
  catchUpBehind: z.number().int().min(1).max(50),
  /**
   * A race question every N seconds while none is on screen (0: only the game's own moments).
   * Optional (added after the first race/1 version); missing means 45.
   */
  askEverySeconds: z.number().int().min(0).max(600).optional(),
};

export const RaceRules = z.object(rulesShape);
export type RaceRules = z.infer<typeof RaceRules>;
/** A partial set of rules, merged over the defaults. */
export const RaceRulesPatch = z.object(rulesShape).partial();
export type RaceRulesPatch = z.infer<typeof RaceRulesPatch>;

export const DEFAULT_RACE_RULES: RaceRules = {
  goal: 20,
  timeLimitMinutes: 25,
  handSize: 3,
  cards: [...BoostKinds, ...SabotageKinds],
  sabotageCooldownSeconds: 20,
  targetCooldownSeconds: 30,
  defendEnabled: true,
  defendSeconds: 10,
  catchUp: true,
  catchUpBehind: 5,
  askEverySeconds: 45,
};

/** Defaults, then each patch in order. Invalid fields throw (use RaceRulesPatch.safeParse first). */
export function resolveRaceRules(...patches: (RaceRulesPatch | undefined)[]): RaceRules {
  const merged: Record<string, unknown> = { ...DEFAULT_RACE_RULES };
  for (const patch of patches) {
    if (!patch) continue;
    for (const [key, value] of Object.entries(patch)) if (value !== undefined) merged[key] = value;
  }
  const rules = RaceRules.parse(merged);
  rules.cards = [...new Set(rules.cards)];
  return rules;
}

// ─── Player → room ─────────────────────────────────────────────────────────────

export const RaceJoin = z.object({
  type: z.literal('race.join'),
  protocol: z.string(),
  code: z.string().min(1).max(16),
  name: z.string().trim().min(1).max(20),
  /** Integration id of the player's game, or "none". */
  game: z.string().min(1).max(64),
  /** Effects the player's game can apply (from its hello). */
  capabilities: z.array(EffectName).max(100),
  /** The token from an earlier race.welcome, to rejoin as the same player. */
  token: z.string().min(1).max(128).optional(),
});

export const RaceReady = z.object({ type: z.literal('race.ready'), ready: z.boolean() });

/** Host only. Starts (or restarts after the end) the race. */
export const RaceStart = z.object({
  type: z.literal('race.start'),
  rules: RaceRulesPatch.optional(),
});

/** The hub's verdict on a normal question. */
export const RaceAnswer = z.object({ type: z.literal('race.answer'), correct: z.boolean() });

export const RacePlay = z.object({
  type: z.literal('race.play'),
  card: Id,
  /** Player id; sabotages only. Optional when there is only one rival. */
  target: Id.optional(),
});

export const RaceDefend = z.object({
  type: z.literal('race.defend'),
  attackId: Id,
  correct: z.boolean(),
});

/** What the player's game said about a race.apply (from its effect.result). */
export const RaceEffect = z.object({
  type: z.literal('race.effect'),
  attackId: Id.optional(),
  boostId: Id.optional(),
  status: z.enum(['applied', 'rejected', 'failed']),
});

export const RaceLeave = z.object({ type: z.literal('race.leave') });

export const PlayerToRoom = z.discriminatedUnion('type', [
  RaceJoin,
  RaceReady,
  RaceStart,
  RaceAnswer,
  RacePlay,
  RaceDefend,
  RaceEffect,
  RaceLeave,
]);

// ─── Room → player ─────────────────────────────────────────────────────────────

export const RaceWelcome = z.object({
  type: z.literal('race.welcome'),
  playerId: Id,
  /** Keep it to rejoin after a dropped connection. */
  token: z.string(),
  host: z.boolean(),
});

export const RacePhase = z.enum(['lobby', 'racing', 'ended']);
export type RacePhase = z.infer<typeof RacePhase>;

export const RacePlayerView = z.object({
  id: Id,
  name: z.string(),
  game: z.string(),
  ready: z.boolean(),
  right: z.number().int(),
  answered: z.number().int(),
  /** How many cards are in their hand. */
  hand: z.number().int(),
  ward: z.boolean(),
  connected: z.boolean(),
  host: z.boolean().optional(),
});
export type RacePlayerView = z.infer<typeof RacePlayerView>;

export const RaceState = z.object({
  type: z.literal('race.state'),
  phase: RacePhase,
  rules: RaceRules,
  players: z.array(RacePlayerView),
  /** Room clock (ms since 1970) when the race ends on time. */
  endsAt: z.number().optional(),
  /** Room clock (ms since 1970) when this state was sent, to correct for clock differences. */
  now: z.number().optional(),
  you: z.object({
    hand: z.array(Card),
    id: Id.optional(),
    /** Room clock when you may send the next sabotage. */
    sabotageReadyAt: z.number().optional(),
  }),
  code: z.string().optional(),
});

export const RaceCardMessage = z.object({
  type: z.literal('race.card'),
  card: Card,
  reason: z.enum(['answer', 'catch-up']),
});

/** To the target: ask a defend question now. */
export const RaceAttack = z.object({
  type: z.literal('race.attack'),
  attackId: Id,
  from: Id,
  card: Card,
  defendSeconds: z.number().int().positive(),
});

/** To the player whose game should apply an effect. */
export const RaceApply = z.object({
  type: z.literal('race.apply'),
  attackId: Id.optional(),
  boostId: Id.optional(),
  effect: z.object({ name: EffectName, params: z.record(z.string(), z.unknown()) }),
  /** Who sent it (the player themselves for boosts). */
  from: Id.optional(),
  card: CardKind.optional(),
});

export const RaceEventKind = z.enum([
  'played',
  'defended',
  'blocked',
  'applied',
  'fallback',
  'joined',
  'left',
]);
export type RaceEventKind = z.infer<typeof RaceEventKind>;

/** A feed line for everyone. Player ids; names are in race.state. */
export const RaceEvent = z.object({
  type: z.literal('race.event'),
  kind: RaceEventKind,
  from: Id.optional(),
  to: Id.optional(),
  card: CardKind.optional(),
});

export const RaceStanding = z.object({
  id: Id,
  name: z.string(),
  right: z.number().int(),
  answered: z.number().int(),
  cardsPlayed: z.number().int(),
  defended: z.number().int(),
});
export type RaceStanding = z.infer<typeof RaceStanding>;

export const RaceEnded = z.object({
  type: z.literal('race.ended'),
  /** Missing on a draw. */
  winner: Id.optional(),
  /** Best first. */
  standings: z.array(RaceStanding),
  reason: z.enum(['goal', 'time', 'players']).optional(),
});

/**
 * Known codes: bad-message, unsupported-protocol, wrong-code, room-full, not-joined, not-host,
 * wrong-phase, not-ready, not-in-hand, bad-target, cooldown, target-cooldown, already-warded,
 * unknown-attack, unknown-token, rate-limited, room-closed, internal. New codes may appear.
 */
export const RaceError = z.object({
  type: z.literal('race.error'),
  code: z.string(),
  message: z.string(),
});

export const RoomToPlayer = z.discriminatedUnion('type', [
  RaceWelcome,
  RaceState,
  RaceCardMessage,
  RaceAttack,
  RaceApply,
  RaceEvent,
  RaceEnded,
  RaceError,
]);

export type RaceJoin = z.infer<typeof RaceJoin>;
export type RaceReady = z.infer<typeof RaceReady>;
export type RaceStart = z.infer<typeof RaceStart>;
export type RaceAnswer = z.infer<typeof RaceAnswer>;
export type RacePlay = z.infer<typeof RacePlay>;
export type RaceDefend = z.infer<typeof RaceDefend>;
export type RaceEffect = z.infer<typeof RaceEffect>;
export type RaceLeave = z.infer<typeof RaceLeave>;
export type PlayerToRoom = z.infer<typeof PlayerToRoom>;
export type RaceWelcome = z.infer<typeof RaceWelcome>;
export type RaceState = z.infer<typeof RaceState>;
export type RaceCardMessage = z.infer<typeof RaceCardMessage>;
export type RaceAttack = z.infer<typeof RaceAttack>;
export type RaceApply = z.infer<typeof RaceApply>;
export type RaceEvent = z.infer<typeof RaceEvent>;
export type RaceEnded = z.infer<typeof RaceEnded>;
export type RaceError = z.infer<typeof RaceError>;
export type RoomToPlayer = z.infer<typeof RoomToPlayer>;
