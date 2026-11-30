import { z } from 'zod';

/**
 * Game Learning wire protocol, version 1.
 *
 * Transport: one WebSocket connection per peer to the hub at ws://127.0.0.1:<port>/.
 * Every message is a JSON object with a "type". The first message a peer sends is "hello".
 * Peers are either a GAME integration (a mod, a plugin, the simulator) or a CLIENT (an overlay, a phone screen).
 *
 * This file is the public contract. Integrations in other languages use the generated JSON Schema
 * (`pnpm --filter @game-learning/protocol schema`). Changes must stay backward compatible within v1:
 * add optional fields and new message types only.
 */
export const PROTOCOL_VERSION = '1';

const Id = z.string().min(1).max(128);
/** Namespaced names: standard ones like "player.died", game-specific ones like "hollow-knight:soul.grant". */
const Name = z.string().regex(/^([a-z0-9-]+:)?[a-z0-9-]+(\.[a-z0-9-]+)*$/);
const Data = z.record(z.string(), z.unknown());

// ─── Standard names ────────────────────────────────────────────────────────────

/** Events a game may report. Games declare which ones they support in "hello". */
export const StandardEvents = {
  playerDied: 'player.died',
  playerRested: 'player.rested',
  /** The player got back what they lost at a death (Hollow Knight: beat their Shade). */
  playerRecovered: 'player.recovered',
  bossStarted: 'boss.started',
  bossEnded: 'boss.ended',
  sceneChanged: 'scene.changed',
  gamePaused: 'game.paused',
  gameResumed: 'game.resumed',
  /**
   * The player is in actual play (a save is loaded), or back at a menu. Games that declare
   * "play.started" get clock-based questions (warm-up, every N minutes, study breaks) only
   * while playing; games that do not are treated as always playing.
   */
  playStarted: 'play.started',
  playStopped: 'play.stopped',
  /** The player pressed the game's "talk" button (live voice): screens open the microphone. */
  voiceTalk: 'voice.talk',
  /**
   * Calm-moment timing: the player can take a question now (alive, in control, not fighting),
   * or not ("player.busy", e.g. just hit, in a boss fight, enemies close). Sent on change, and
   * once after connecting. Games that declare "player.calm" get interrupting questions (every N
   * minutes, a new area) only in calm moments; see docs/PROTOCOL.md. Optional data:
   * { reason: string } on "player.busy" (e.g. "hurt", "boss", "enemy", "away").
   */
  playerCalm: 'player.calm',
  playerBusy: 'player.busy',
} as const;

/** Effects the hub may ask a game to apply. Games declare which ones they support in "hello". */
export const StandardEffects = {
  /** params: { amount: number } — in-game money (Geo in Hollow Knight). */
  currencyGrant: 'currency.grant',
  /** params: { amount: number } — health points / masks. */
  healthRestore: 'health.restore',
  /** params: { text: string, language: string } — show a short message in the game. */
  messageShow: 'message.show',
} as const;

// ─── Devices and surfaces ───────────────────────────────────────────────────────
// The protocol does not assume a PC. A "surface" is anything that shows questions:
// a PC overlay, a phone page, a TV app, or the game's own UI (for example a console
// player in a Minecraft Bedrock server). See docs/PLATFORMS.md.

/** How a player can answer on a surface. */
export const InputKind = z.enum(['keyboard', 'mouse', 'touch', 'controller', 'voice']);

export const SurfaceKind = z.enum([
  'overlay',
  'phone',
  'tablet',
  'tv',
  'web',
  'terminal',
  'in-game',
]);

/** What a surface can do, so the hub can adapt (shorter text, no audio, controller hints…). */
export const SurfaceInfo = z.object({
  kind: SurfaceKind,
  input: z.array(InputKind).describe('Ways the player can answer here'),
  audio: z.boolean().optional().describe('Can play sound'),
  /** Roughly how many characters fit on one line; omit if unknown. */
  lineLength: z.number().int().positive().optional(),
  /** Question kinds this surface can show. Omitted: multiple-choice and true-false only. */
  questionKinds: z.array(z.string()).optional(),
  /**
   * Languages this surface can draw (BCP 47 primary tags, e.g. "en"). When the pack's language is
   * not in the list, questions stay on the app's own screens. Omitted: any language.
   */
  languages: z.array(z.string()).optional(),
});

// ─── Handshake ─────────────────────────────────────────────────────────────────

export const GameHello = z.object({
  type: z.literal('hello'),
  protocol: z.string(),
  role: z.literal('game'),
  /** Pairing token from the hub's discovery file. Stops web pages and strangers from connecting. */
  token: z.string(),
  integration: z.object({
    id: Id.describe('Stable id of the integration, e.g. "hollow-knight"'),
    name: z.string(),
    version: z.string(),
  }),
  game: z.object({ id: Id, name: z.string(), version: z.string().optional() }),
  capabilities: z.object({
    events: z.array(Name).describe('Event names this integration can send'),
    effects: z.array(Name).describe('Effect names this integration can apply'),
    /**
     * Set when the game can show questions in its own UI and send the answers back.
     * The hub then sends it "challenge", "feedback" and "reward" like any screen.
     * This is how players on consoles or phones can learn inside the game.
     */
    surface: SurfaceInfo.optional(),
    /**
     * The game can show the companion's settings in its own options menu. The hub then sends
     * "settings" (current values) and accepts "settings.set".
     */
    settingsMenu: z.boolean().optional(),
    /**
     * The game draws the companion character itself, next to the player (e.g. the Hollow Knight
     * mod). Other screens may then hide their own companion while the player wants it in the game.
     */
    companion: z.boolean().optional(),
  }),
});

export const ClientHello = z.object({
  type: z.literal('hello'),
  protocol: z.string(),
  role: z.literal('client'),
  token: z.string(),
  client: z.object({ id: Id, name: z.string(), version: z.string() }),
  /** BCP 47 language the client prefers for UI text, e.g. "ar". */
  language: z.string().optional(),
  /** What this screen is and how the player answers on it. Older clients omit it. */
  surface: SurfaceInfo.optional(),
});

export const Hello = z.discriminatedUnion('role', [GameHello, ClientHello]);

export const Welcome = z.object({
  type: z.literal('welcome'),
  protocol: z.string(),
  sessionId: Id,
});

export const ErrorMessage = z.object({
  type: z.literal('error'),
  code: z.enum(['bad-message', 'unauthorized', 'unsupported-protocol', 'internal']),
  message: z.string(),
});

// ─── Game ⇄ hub ───────────────────────────────────────────────────────────────

export const GameEvent = z.object({
  type: z.literal('event'),
  id: Id.describe('Unique per event, so retries can be ignored'),
  name: Name,
  /** ISO 8601 time the event happened in the game. */
  at: z.string(),
  data: Data.optional(),
});

export const Effect = z.object({
  type: z.literal('effect'),
  id: Id,
  name: Name,
  params: Data,
});

export const EffectResult = z.object({
  type: z.literal('effect.result'),
  effectId: Id,
  status: z.enum(['applied', 'rejected', 'failed']),
  message: z.string().optional(),
});

// ─── Hub ⇄ client ─────────────────────────────────────────────────────────────

/** A question as shown to the player. The answer never leaves the hub before the player answers. */
export const ChallengeView = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('multiple-choice'),
    prompt: z.string(),
    choices: z.array(z.string()),
  }),
  z.object({ kind: z.literal('true-false'), prompt: z.string() }),
  z.object({ kind: z.literal('typed'), prompt: z.string() }),
  /** Items in a shuffled order; the player puts them in the right order. */
  z.object({ kind: z.literal('ordering'), prompt: z.string(), items: z.array(z.string()) }),
  /** Match each `left` item (in order) with one of the `right` items (shuffled). */
  z.object({
    kind: z.literal('matching'),
    prompt: z.string(),
    left: z.array(z.string()),
    right: z.array(z.string()),
  }),
]);

/** Question kinds a surface can show (see SurfaceInfo.questionKinds). */
export const ChallengeKind = z.enum([
  'multiple-choice',
  'true-false',
  'typed',
  'ordering',
  'matching',
]);

export const ChallengeMessage = z.object({
  type: z.literal('challenge'),
  id: Id,
  /** Why it appeared, e.g. "player.died", so the UI can say "You fell! Answer to recover." */
  reason: z.string(),
  language: z.string(),
  view: ChallengeView,
  /** Where to fetch the question read aloud (pre-made audio), if the pack has it. */
  audioUrl: z.string().optional(),
  /** Seconds to answer; screens show a countdown. Running out counts as a wrong answer. */
  timeLimitSeconds: z.number().positive().optional(),
  /**
   * How many hints the player may ask for ("hint.request"). Omitted: no hints. A right answer
   * after a hint earns half the reward.
   */
  hints: z.number().int().positive().optional(),
  /**
   * Set on a follow-up step after a right answer. "why": the player picks the reason for the
   * answer they just gave (a normal multiple-choice view; the offer is the bonus). Screens may
   * style it; older ones show it like any question.
   */
  followUp: z.enum(['why']).optional(),
  /**
   * Reward offered for a correct answer, already limited to what the game supports. It fits the
   * moment (`reason`): e.g. full soul after a death, a shield before a boss.
   */
  offer: z.array(
    z.object({
      kind: z.enum(['xp', 'effect']),
      name: z.string(),
      amount: z.number(),
      /** The line screens say when this reward arrives (see RewardMessage.line). */
      line: z.string().optional(),
    }),
  ),
  /**
   * The in-game rewards in `offer` are already multiplied by this streak bonus (e.g. 2 on every
   * 3rd right answer in a row). Absent: no bonus. The card says so before the player answers.
   */
  streakBonus: z.number().positive().optional(),
});

export const Answer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('choice'), index: z.number().int().min(0) }),
  z.object({ kind: z.literal('boolean'), value: z.boolean() }),
  z.object({ kind: z.literal('text'), value: z.string().max(200) }),
  /** The items in the order the player chose (item texts). */
  z.object({ kind: z.literal('order'), items: z.array(z.string()) }),
  /** For each `left` item, in order, the `right` item the player matched with it. */
  z.object({ kind: z.literal('pairs'), right: z.array(z.string()) }),
]);

export const AnswerMessage = z.object({
  type: z.literal('answer'),
  challengeId: Id,
  answer: Answer,
  /**
   * The player said "I'm sure" before answering (optional). Sure and right doubles the reward;
   * sure and wrong is a good one to review. Screens without the button never send it.
   */
  sure: z.boolean().optional(),
});

export const DismissMessage = z.object({ type: z.literal('dismiss'), challengeId: Id });

export const FeedbackMessage = z.object({
  type: z.literal('feedback'),
  challengeId: Id,
  correct: z.boolean(),
  correctAnswer: Answer,
  explanation: z.string(),
  /** Rewards actually granted. Effects appear here only after the game confirmed them. */
  rewards: z.array(
    z.object({ kind: z.enum(['xp', 'effect']), name: z.string(), amount: z.number() }),
  ),
  /** True when the time limit ran out (no answer was given). */
  timedOut: z.boolean().optional(),
  /** The player said "I'm sure" (echoed so the screen can say "sure and right: double!"). */
  sure: z.boolean().optional(),
  /** After a wrong answer: the part of the lesson that teaches it (Markdown). */
  learnMore: z.object({ title: z.string(), body: z.string() }).optional(),
  /**
   * After a wrong answer: a short memory tip (a mnemonic, a vivid comparison, a little trick)
   * that helps remember the right answer next time, when the question has one.
   */
  tip: z.string().optional(),
});

/**
 * Current settings, for a game that shows them in its own menu (capabilities.settingsMenu).
 * Sent on connect and after every change. `locked`: a PIN protects them; show them read-only.
 */
export const SettingsMessage = z.object({
  type: z.literal('settings'),
  values: Data,
  locked: z.boolean(),
  /** The content's language (BCP 47), for the game's own text before any question arrives. */
  language: z.string().optional(),
});

/**
 * Change one setting from the game's menu. The companion checks the value; when the change
 * needs a restart it reconnects a few seconds later. Refused while locked.
 */
export const SettingsSetMessage = z.object({
  type: z.literal('settings.set'),
  key: z.string().min(1).max(64),
  value: z.unknown(),
});

/** The player asks for a hint on the question on screen. */
export const HintRequestMessage = z.object({ type: z.literal('hint.request'), challengeId: Id });

/** A hint. Screens show it on the question card; every screen gets it. */
export const HintMessage = z.object({
  type: z.literal('hint'),
  challengeId: Id,
  /** Choices to grey out (indexes into view.choices, all hints so far). Keys keep their numbers. */
  removeChoices: z.array(z.number().int().min(0)),
  /** A clue (Markdown when it is a lesson part), with a title for lesson parts. */
  text: z.string().optional(),
  title: z.string().optional(),
  /** Hints still available for this question. */
  remaining: z.number().int().min(0),
});

/** Sent when the game confirms (or refuses) an in-game reward after feedback was shown. */
/**
 * A short lesson to read (e.g. at a bench), then a question about it. Screens show it with a
 * "Continue" button and send `lesson.done`; the hub then asks the question.
 */
export const LessonMessage = z.object({
  type: z.literal('lesson'),
  id: Id,
  reason: z.string(),
  language: z.string(),
  title: z.string(),
  /** Markdown. */
  body: z.string(),
});

/**
 * A study break: play pauses until the player has done enough (right answers, questions or
 * minutes). Sent when it starts, after each step, and when it ends. Questions come as usual.
 */
export const StudyBreakMessage = z.object({
  type: z.literal('break'),
  id: Id,
  state: z.enum(['started', 'progress', 'ended']),
  language: z.string(),
  /** What unlocks the game again. */
  unlock: z.enum(['right-answers', 'questions', 'minutes']),
  needed: z.number(),
  done: z.number(),
  /** Whether the player may end the break early. */
  skippable: z.boolean(),
});

/** The player ends a study break early (only when it is skippable). */
export const BreakSkipMessage = z.object({ type: z.literal('break.skip'), breakId: Id });

/**
 * The player asks for a question or a lesson now (e.g. by voice: "quiz me", "teach me
 * something"). Ignored while a question, lesson or study break is already open.
 */
export const RequestMessage = z.object({
  type: z.literal('request'),
  what: z.enum(['question', 'lesson']),
  /**
   * A question again, by its words (live voice: "quiz me on what I got wrong" picks one the
   * player missed before). Unknown words: a question as usual.
   */
  prompt: z.string().max(500).optional(),
});

/**
 * Live voice: the companion gives a bonus for effort (a great explanation, trying again). The
 * hub decides: only rewards the game supports, a fixed size, and a few per 10 minutes.
 */
export const CompanionBonusMessage = z.object({
  type: z.literal('companion.bonus'),
  size: z.enum(['small', 'big']),
  /** Why, in a few words (for the log). */
  reason: z.string().max(200),
});

/**
 * Live voice: the companion's voice starts or stops, or the microphone opens or closes (sent by
 * the screen that plays it). The hub passes it to games, which show the companion talking (its
 * mouth moving), a "listening" sign, and may lower their own sound meanwhile.
 */
export const CompanionVoiceMessage = z.object({
  type: z.literal('companion.voice'),
  speaking: z.boolean(),
  /** The microphone is open for the companion (games show a "listening" sign). */
  listening: z.boolean().optional(),
});

/**
 * Something happened in the game that a screen may react to (live voice: "ooh, a boss!"). The
 * hub passes on a few game events as they come: player.died, player.rested, boss.started,
 * boss.ended, area.entered, play.started, play.stopped.
 */
export const MomentMessage = z.object({
  type: z.literal('moment'),
  name: Name,
  data: Data.optional(),
});

/** The player pressed the game's talk button (event "voice.talk"): open the microphone now. */
export const TalkMessage = z.object({ type: z.literal('talk') });

/** The player finished reading a lesson. */
export const LessonDoneMessage = z.object({ type: z.literal('lesson.done'), lessonId: Id });

/** A fact to show without stopping play (e.g. while the game loads). No answer expected. */
export const FactMessage = z.object({
  type: z.literal('fact'),
  id: Id,
  language: z.string(),
  text: z.string(),
  /** Where it comes from, e.g. the lesson title. */
  source: z.string().optional(),
  /** Why it is shown, e.g. "loading.started" or "npc.talked" (screens may show it longer). */
  reason: z.string().optional(),
});

/**
 * Something the companion should say that is not about a question. Screens pick their own words
 * for the kind (in their language). "back-off": the player put off several questions in a row,
 * so the hub asks less often for a while ("I'll give you some space").
 */
export const NoticeMessage = z.object({
  type: z.literal('notice'),
  id: Id,
  kind: z.enum(['back-off']),
  language: z.string(),
});

export const RewardMessage = z.object({
  type: z.literal('reward'),
  challengeId: Id,
  name: z.string(),
  amount: z.number(),
  status: z.enum(['applied', 'rejected', 'failed']),
  /**
   * A reward that fits the moment has its own line: "respawn" (full soul after a death),
   * "boss" (a shield for the fight), "streak" (Lifeblood for a streak). Screens say it when the
   * reward is applied (locale key companion.rewardLines.<line>); unknown lines: the usual one.
   */
  line: z.string().optional(),
});

export const StateMessage = z.object({
  type: z.literal('state'),
  games: z.array(
    z.object({
      integrationId: z.string(),
      gameName: z.string(),
      effects: z.array(z.string()),
      /** The game shows questions in its own UI, so other screens can stay out of the way. */
      showsChallenges: z.boolean().optional(),
      /** In actual play (a save is loaded), not at a menu. Screens may greet the player then. */
      playing: z.boolean().optional(),
      /** The game draws the companion itself (capabilities.companion, and it shows the questions). */
      drawsCompanion: z.boolean().optional(),
    }),
  ),
  xp: z.number(),
  streak: z.number(),
  /** Today's answers toward the daily goal, when there is one. */
  today: z.object({ answered: z.number(), goal: z.number() }).optional(),
  /** The question of the day and today's short review, when they are on. */
  daily: z
    .object({
      /** The player's local day, e.g. "2026-11-28". */
      day: z.string(),
      /** The question of the day was answered today (right or wrong). */
      answered: z.boolean(),
      correct: z.boolean().optional(),
      /** Review questions answered today (the question of the day is the first). */
      done: z.number(),
      /** How many make a review day (the streak shield). */
      needed: z.number(),
      /** XP for a right question of the day. */
      xp: z.number(),
      /** Streak shields are on: a review day keeps the streak without play. */
      shields: z.boolean(),
      /** Days in a row with the daily goal met or kept by a shield (0 without a daily goal). */
      dayStreak: z.number(),
    })
    .optional(),
  pack: z.object({ id: z.string(), title: z.string(), questions: z.number() }).optional(),
});

/**
 * Streamer mode: how the streamer's Twitch chat votes on the question on screen (1-4, !1, A-D).
 * Sent when a question opens, as votes come in, and once more with `result` after the answer.
 * Only for fun: the player's own answer is the one that counts (unless "chat decides" is on and
 * the player did not answer in time). Screens that do not know it can ignore it.
 */
export const ChatVotesMessage = z.object({
  type: z.literal('chat.votes'),
  challengeId: Id,
  /** The Twitch channel being read. */
  channel: z.string(),
  /**
   * Connection to the chat: votes only arrive while "connected". "not-found": Twitch never
   * confirmed joining the channel (no such channel: check the name).
   */
  status: z.enum(['connecting', 'connected', 'offline', 'not-found']),
  /** Votes per choice (true/false: true first). */
  counts: z.array(z.number().int().min(0)),
  /** How many viewers voted. */
  voters: z.number().int().min(0),
  /** "Chat decides": chat's majority is sent as the answer when the time runs out. */
  decides: z.boolean(),
  /** With `decides`: seconds from the question until chat's answer is sent. */
  decideSeconds: z.number().positive().optional(),
  /** After the answer: chat's majority (none when nobody voted) and whether it was right. */
  result: z
    .object({
      majority: z.number().int().min(0).optional(),
      right: z.boolean(),
      /** Chat's answer was the one sent ("chat decides"). */
      decided: z.boolean().optional(),
    })
    .optional(),
  /** Chat's score this session: right majorities, of questions chat voted on. */
  score: z.object({ right: z.number().int().min(0), rounds: z.number().int().min(0) }),
  /** Viewers with the most right answers this session (omitted when the streamer hides them). */
  top: z
    .array(z.object({ name: z.string().max(64), right: z.number().int().min(0) }))
    .max(10)
    .optional(),
});

/**
 * A screen asks for the question of the day, or the next question of today's short review
 * once it is answered. The hub answers this screen only, with "daily.question" (or a "state"
 * when today's review is done or the feature is off).
 */
export const DailyAskMessage = z.object({ type: z.literal('daily.ask') });

/** A question of today's review. Step 0 is the question of the day. */
export const DailyQuestionMessage = z.object({
  type: z.literal('daily.question'),
  id: Id,
  step: z.number().int().min(0),
  /** Questions in the whole review (step + 1 of steps). */
  steps: z.number().int().positive(),
  language: z.string(),
  view: ChallengeView,
  audioUrl: z.string().optional(),
  /** XP for a right answer. */
  xp: z.number(),
});

export const DailyAnswerMessage = z.object({
  type: z.literal('daily.answer'),
  id: Id,
  answer: Answer,
});

/** The result of a review answer, to the screen that answered. */
export const DailyFeedbackMessage = z.object({
  type: z.literal('daily.feedback'),
  id: Id,
  step: z.number().int().min(0),
  correct: z.boolean(),
  correctAnswer: Answer,
  explanation: z.string(),
  /** Rewards actually granted (XP only: no game needs to be running). */
  rewards: z.array(
    z.object({ kind: z.enum(['xp', 'effect']), name: z.string(), amount: z.number() }),
  ),
  /** Review questions answered today, and how many make a review day. */
  done: z.number(),
  needed: z.number(),
  learnMore: z.object({ title: z.string(), body: z.string() }).optional(),
});

// ─── Unions per direction ─────────────────────────────────────────────────────

export const GameToHub = z.discriminatedUnion('type', [
  GameEvent,
  EffectResult,
  AnswerMessage, // only from games that declared a surface
  DismissMessage,
  LessonDoneMessage,
  BreakSkipMessage,
  HintRequestMessage,
  SettingsSetMessage,
]);
export const HubToGame = z.discriminatedUnion('type', [
  Welcome,
  ErrorMessage,
  Effect,
  ChallengeMessage, // only to games that declared a surface
  FeedbackMessage,
  RewardMessage,
  LessonMessage,
  FactMessage,
  StudyBreakMessage,
  HintMessage,
  SettingsMessage,
  CompanionVoiceMessage,
  NoticeMessage,
]);
export const ClientToHub = z.discriminatedUnion('type', [
  AnswerMessage,
  RequestMessage,
  CompanionBonusMessage,
  CompanionVoiceMessage,
  DismissMessage,
  LessonDoneMessage,
  BreakSkipMessage,
  HintRequestMessage,
  DailyAskMessage,
  DailyAnswerMessage,
]);
export const HubToClient = z.discriminatedUnion('type', [
  Welcome,
  ErrorMessage,
  StateMessage,
  ChallengeMessage,
  FeedbackMessage,
  RewardMessage,
  LessonMessage,
  FactMessage,
  StudyBreakMessage,
  HintMessage,
  TalkMessage,
  MomentMessage,
  ChatVotesMessage,
  DailyQuestionMessage,
  DailyFeedbackMessage,
  NoticeMessage,
]);

export type GameHello = z.infer<typeof GameHello>;
export type ClientHello = z.infer<typeof ClientHello>;
export type Hello = z.infer<typeof Hello>;
export type InputKind = z.infer<typeof InputKind>;
export type SurfaceInfo = z.infer<typeof SurfaceInfo>;
export type Welcome = z.infer<typeof Welcome>;
export type ErrorMessage = z.infer<typeof ErrorMessage>;
export type GameEvent = z.infer<typeof GameEvent>;
export type Effect = z.infer<typeof Effect>;
export type EffectResult = z.infer<typeof EffectResult>;
export type ChallengeView = z.infer<typeof ChallengeView>;
export type ChallengeMessage = z.infer<typeof ChallengeMessage>;
export type Answer = z.infer<typeof Answer>;
export type RequestMessage = z.infer<typeof RequestMessage>;
export type AnswerMessage = z.infer<typeof AnswerMessage>;
export type FeedbackMessage = z.infer<typeof FeedbackMessage>;
export type RewardMessage = z.infer<typeof RewardMessage>;
export type StateMessage = z.infer<typeof StateMessage>;
export type GameToHub = z.infer<typeof GameToHub>;
export type HubToGame = z.infer<typeof HubToGame>;
export type ClientToHub = z.infer<typeof ClientToHub>;
export type HubToClient = z.infer<typeof HubToClient>;
export type MomentMessage = z.infer<typeof MomentMessage>;
export type LessonMessage = z.infer<typeof LessonMessage>;
export type FactMessage = z.infer<typeof FactMessage>;
export type StudyBreakMessage = z.infer<typeof StudyBreakMessage>;
export type HintMessage = z.infer<typeof HintMessage>;
export type HintRequestMessage = z.infer<typeof HintRequestMessage>;
export type SettingsMessage = z.infer<typeof SettingsMessage>;
export type SettingsSetMessage = z.infer<typeof SettingsSetMessage>;
export type ChatVotesMessage = z.infer<typeof ChatVotesMessage>;
export type DailyQuestionMessage = z.infer<typeof DailyQuestionMessage>;
export type DailyFeedbackMessage = z.infer<typeof DailyFeedbackMessage>;
export type DailyAnswerMessage = z.infer<typeof DailyAnswerMessage>;
export type NoticeMessage = z.infer<typeof NoticeMessage>;
