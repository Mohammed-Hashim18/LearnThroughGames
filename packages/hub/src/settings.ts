import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { profileDir } from './profiles.ts';
import { readOwnTemplate } from './templates.ts';

/**
 * Player settings, editable without touching code:
 *   %APPDATA%\game-learning\settings.json (see configDir() for other systems)
 * Every field is optional; missing fields use the defaults below.
 */
export const Settings = z.object({
  /**
   * The template: a built-in one (see TEMPLATES) or the player's own ("my-…", see
   * templates.ts). Values written in the file win over it, so remove a field to let the
   * template decide it.
   */
  preset: z.string().min(1).max(60).default('gentle'),
  /** Content pack folder to study. */
  packDir: z.string().optional(),
  /** Language of the app's windows and menus; "auto" follows the content pack's language. */
  uiLanguage: z.enum(['auto', 'ar', 'en']).default('auto'),
  /** Seconds between two questions after deaths. */
  cooldownSeconds: z.number().min(0).max(3600).default(30),
  /** When to ask: after a death. */
  askOnDeath: z.boolean().default(true),
  /** When to ask: when resting at a bench (a calm moment for a review). */
  askAtBench: z.boolean().default(true),
  /** When to ask: on entering a new area of the game. */
  askOnNewArea: z.boolean().default(false),
  /** When to ask: just before a boss fight. */
  askBeforeBoss: z.boolean().default(false),
  /** When to ask: every N minutes of play (0 = never). */
  askEveryMinutes: z.number().min(0).max(240).default(0),
  /**
   * Calm moments: in games that can tell (the Hollow Knight mod), questions from the clock or a
   * new area wait until the player is not fighting (not just hit, no boss, no enemy close, on the
   * ground). Deaths, benches and "before a boss" stay immediate.
   */
  waitForCalm: z.boolean().default(true),
  /** The longest a question waits for a calm moment, in seconds. */
  calmMaxWaitSeconds: z.number().int().min(5).max(600).default(60),
  /** No calm moment in time: "drop" the question (never interrupt) or "ask" it anyway. */
  calmFallback: z.enum(['drop', 'ask']).default('drop'),
  /** Seconds without taking damage before the player counts as calm again (the game checks it). */
  calmAfterHitSeconds: z.number().min(1).max(30).default(4),
  /**
   * At most this many questions in any hour, from all moments together (0 = no limit). The
   * warm-up and study breaks are not counted.
   */
  maxQuestionsPerHour: z.number().int().min(0).max(120).default(20),
  /**
   * Pressing "Later" 3 times in 10 minutes makes the moments wait twice as long for 15 minutes
   * (the companion says it gives you some space).
   */
  backOffOnSkip: z.boolean().default(true),
  /** In-game currency (Geo in Hollow Knight) for a right answer, when the game supports it. */
  currencyReward: z.number().int().min(0).max(1000).default(50),
  /**
   * Knowledge bonus: in-game rewards grow with your answer streak (up to x2) and with how much
   * you know long-term (up to x2 more).
   */
  knowledgeBonus: z.boolean().default(false),
  /** Streak bonus: every 3rd right answer in a row doubles that answer's in-game reward. */
  streakBonus: z.boolean().default(true),
  /** Give rewards inside the game. When false, only XP in the companion. */
  rewardsInGame: z.boolean().default(true),
  /** The companion's powers for right answers, in games that support them (Hollow Knight: soul and a shield). */
  companionPowers: z.boolean().default(true),
  /**
   * Reward after a death: "respawn" (back on your feet with full soul, and half the Geo) or
   * "standard" (the same as any question). Needs the companion's powers.
   */
  rewardOnDeath: z.enum(['respawn', 'standard']).default('respawn'),
  /**
   * Reward before a boss: "shield" (a shield for the start of the fight, a spell of soul and half
   * the Geo) or "standard". Needs the companion's powers.
   */
  rewardBeforeBoss: z.enum(['shield', 'standard']).default('shield'),
  /**
   * Reward at a bench: "calm" (XP and half the Geo; resting already heals) or "standard".
   */
  rewardAtBench: z.enum(['calm', 'standard']).default('calm'),
  /**
   * Every N right answers in a row add a blue Lifeblood mask (0 = never). Needs the companion's
   * powers; Lifeblood goes away at the next bench, as in the game.
   */
  rewardStreakLifeblood: z.number().int().min(0).max(20).default(5),
  /** How many Lifeblood masks a streak gives (1 to 3). */
  lifebloodMasks: z.number().int().min(1).max(3).default(1),
  /**
   * When to show the small XP badge: "always", "with-questions" (only while a question is on
   * screen) or "never". Ctrl+Shift+H hides or shows it at any time.
   */
  xpBadge: z.enum(['always', 'with-questions', 'never']).default('always'),
  /** The companion character: it presents questions and cheers you on (docs/COMPANION.md). */
  companion: z.boolean().default(true),
  /**
   * Games that can draw the companion themselves (the Hollow Knight mod) show it inside the game,
   * next to the player's character: it works in exclusive full screen too. The overlay then hides
   * its own companion while such a game is connected. Off: the overlay shows it (borderless only).
   */
  companionInGame: z.boolean().default(true),
  /**
   * Where a game that draws the companion itself puts it: "follow" (floats behind the player's
   * character), "corner" (stays small in the bottom-left corner of the screen, still reacts) or
   * "hidden" (not drawn; the overlay does not show its own either, so there is none).
   */
  companionPlace: z.enum(['follow', 'corner', 'hidden']).default('follow'),
  /** Short sounds for right and wrong answers and rewards. */
  sounds: z.boolean().default(true),
  /** Volume of those sounds, 0 to 1. */
  soundVolume: z.number().min(0).max(1).default(0.6),
  /** Read questions aloud when the pack has audio files. */
  voice: z.boolean().default(true),
  /**
   * Answer by voice (multiple choice, true/false, typed): press the mic button or the voice
   * hotkey and say the answer. Speech is recognised on this PC (Whisper); the first use
   * downloads the speech model once from Hugging Face, then it works offline. Nothing the
   * player says leaves the PC (docs/PRIVACY.md).
   */
  voiceAnswers: z.boolean().default(false),
  /**
   * Speech model: "tiny" (about 40 MB, fastest), "base" (about 80 MB, the default) or "small"
   * (about 250 MB, best for Arabic, about 4 times slower).
   */
  voiceModel: z.enum(['tiny', 'base', 'small']).default('base'),
  /** Hotkey to answer by voice, also while the game shows the question (empty = none). */
  voiceHotkey: z.string().max(40).default('CommandOrControl+Shift+V'),
  /**
   * Live voice: talk with the companion like a voice chat. It asks the question out loud, you
   * answer in your own words, it replies in about a second and can teach lessons. Needs the
   * internet: your voice and the question go to Google (Gemini Live) or Groq
   * (docs/VOICE-LIVE.md). "own-key": your own free key; "hosted": our server's free minutes.
   * Off by default; turning it on asks for agreement first (a parent's, for a child).
   */
  liveVoice: z.enum(['off', 'own-key', 'hosted']).default('off'),
  /** Set when the player (or a parent) agreed to what live voice sends; asked again when off. */
  liveVoiceAgreed: z.boolean().default(false),
  /**
   * Which service: "gemini" (Gemini Live, one voice stream both ways, fastest) or "groq" (fast
   * speech-to-text and a fast open model on Groq, with the Windows voices; own key only).
   */
  liveVoiceEngine: z.enum(['gemini', 'groq']).default('gemini'),
  /**
   * "paused": the game shows the question and pauses; the microphone is open until it is
   * answered. "keep-playing": the game keeps running; the companion asks out loud and you press
   * the voice hotkey to talk (questions go to the overlay instead of the game).
   */
  liveVoiceMode: z.enum(['paused', 'keep-playing']).default('paused'),
  /**
   * When the companion listens, besides questions and lessons:
   * "when-asked": right after it speaks, and when you press the voice hotkey.
   * "wake-word": also when you call it ("hey buddy", "يا رفيق"). The microphone listens on this
   * PC only (a small Whisper model, downloaded once); nothing goes online until it hears the
   * wake word.
   * "always": everything you say during play goes to the companion (online; best with
   * headphones, and it uses more of the free minutes).
   */
  liveVoiceListen: z.enum(['when-asked', 'wake-word', 'always']).default('when-asked'),
  /** Your own wake phrases, comma separated (empty: "hey buddy", "يا رفيق" and similar). */
  liveVoiceWakeWords: z.string().max(200).default(''),
  /** At a bench, the companion teaches the lesson out loud (you can ask "why?") before the question. */
  liveVoiceTeach: z.boolean().default(true),
  /** The companion also says "did you know" facts out loud while you talk. */
  liveVoiceFacts: z.boolean().default(false),
  /**
   * The companion remembers you between sessions: short notes it saves (what you find hard,
   * what you like) and questions you got wrong, kept on this PC only and added to its prompt.
   */
  liveVoiceMemory: z.boolean().default(true),
  /** The companion says a short line at game moments (a boss, a new area) while it is talking with you. */
  liveVoiceReact: z.boolean().default(true),
  /** The companion's voice (Gemini Live's voices); "default": the model's own. */
  liveVoiceVoice: z
    .enum(['default', 'Puck', 'Kore', 'Aoede', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Zephyr'])
    .default('default'),
  /**
   * Only the pack's language: with an Arabic pack the companion speaks only Arabic and takes
   * answers only in Arabic (it asks again in Arabic); the same for English.
   */
  liveVoiceLanguageOnly: z.boolean().default(true),
  /**
   * What the companion may talk about: only the study material (and the questions), school
   * knowledge (the default), or open chat. Always kind and safe for children.
   */
  liveVoiceTopics: z.enum(['material', 'school', 'open']).default('school'),
  /**
   * The question card while the companion asks out loud: shown, or voice only (the card stays
   * hidden while live voice works, and comes back when it cannot be reached).
   */
  liveVoiceCard: z.enum(['show', 'voice-only']).default('show'),
  /**
   * With live voice on, a question every N minutes of play, at a calm moment (0: only the
   * usual moments). Talking is quicker than the card, so it can ask more often.
   */
  liveVoiceAskEveryMinutes: z.number().min(0).max(60).default(4),
  /**
   * The companion may give a bonus reward for effort (a great explanation, trying again); the
   * hub limits it to 3 in 10 minutes and the game's usual rewards.
   */
  liveVoiceBonus: z.boolean().default(true),
  /** Which Arabic it speaks: "any" (its choice), standard, Gulf, Yemeni, Egyptian or Levantine. */
  liveVoiceDialect: z
    .enum(['any', 'msa', 'gulf', 'yemeni', 'egyptian', 'levantine'])
    .default('any'),
  /**
   * The game's sound while the companion listens or talks, in percent (100: unchanged). Games
   * that support it (Hollow Knight) fade down so the microphone hears you over the game.
   */
  liveVoiceDuck: z.number().int().min(0).max(100).default(30),
  /** Gemini Live model (docs/VOICE-LIVE.md has the speed test). */
  liveVoiceModel: z.string().min(1).max(80).default('gemini-3.8-live'),
  /** Groq text model for the "groq" engine. */
  liveVoiceGroqModel: z.string().min(1).max(80).default('llama-3.3-70b-versatile'),
  /** The free-minutes server for "hosted" (a Cloudflare Worker, see apps/live-worker). */
  liveVoiceServer: z
    .string()
    .max(200)
    .default('https://game-learning-live.mohammed-web.workers.dev'),
  /**
   * Hotkey that opens "Ask the companion" on the app window: type a question, the companion
   * answers from the pack's own lessons and facts, offline (empty = none; the main window always
   * has the box).
   */
  askHotkey: z.string().max(40).default('CommandOrControl+Shift+A'),
  /**
   * Offer "Ask your own AI" after an answer: copies a prompt with the question and the passages
   * found, to paste into the player's own AI chat. No key; the app sends nothing.
   */
  askOwnAi: z.boolean().default(false),
  /** Size of the question card text: 1 = normal, 1.5 = 50% bigger. */
  textScale: z.number().min(0.5).max(3).default(1),
  /**
   * Where questions appear: "game" (inside the game, when its mod can draw them: works in full
   * screen and with a controller) or "overlay" (always on the companion window).
   */
  questionScreen: z.enum(['game', 'overlay']).default('game'),
  /** Review questions in a row when the game starts (0 = no warm-up). */
  warmUpQuestions: z.number().int().min(0).max(10).default(0),
  /** Homework first: the first N minutes of play ask a question every 2 minutes (0 = off). */
  homeworkMinutes: z.number().int().min(0).max(60).default(0),
  /** At a bench, show a short lesson section before the question about it. */
  lessonAtBench: z.boolean().default(false),
  /** Study break: pause play every N minutes of play to study (0 = never). */
  studyBreakEveryMinutes: z.number().min(0).max(240).default(0),
  /** What ends a study break: right answers, questions answered, or minutes. */
  studyBreakUnlock: z.enum(['right-answers', 'questions', 'minutes']).default('right-answers'),
  /** How many right answers / questions / minutes end the break. */
  studyBreakAmount: z.number().int().min(1).max(60).default(5),
  /** Whether the player may end a study break early. */
  studyBreakSkippable: z.boolean().default(true),
  /** Seconds to answer a question (0 = no limit). Running out counts as wrong. */
  answerSeconds: z.number().int().min(0).max(60).default(0),
  /**
   * Hints a player may ask for on each question (0 = none): grey out a wrong choice, a first
   * letter, then the lesson part. A right answer after a hint earns half.
   */
  hints: z.number().int().min(0).max(3).default(0),
  /**
   * After a wrong answer, the companion gives a short memory tip (a mnemonic or a comparison)
   * when the question has one, to help remember the right answer next time.
   */
  memoryTips: z.boolean().default(true),
  /**
   * "Tomorrow's test": a lesson id of the studied pack; questions come only from it. Empty: all
   * lessons. Chosen in the main window.
   */
  focusLesson: z.string().max(80).default(''),
  /**
   * Exam countdown: the exam's day as YYYY-MM-DD (empty: none). In the last two weeks before it
   * every question gets its turn, oldest reviews first, so everything is fresh on the day.
   */
  examDate: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .default(''),
  /**
   * "Why?" after a right answer: the chance, in percent, of a quick second step that asks for the
   * reason (never twice in a row, never in a study break). 0 = never.
   */
  whyChance: z.number().int().min(0).max(100).default(25),
  /** Extra reward for knowing why, in percent of the question's reward. */
  whyBonus: z.number().int().min(0).max(200).default(50),
  /** Questions to answer per day; 0 = no daily goal. */
  dailyGoal: z.number().int().min(0).max(200).default(10),
  /**
   * Quiet hours (whole hours, local time): no questions, lessons or facts from quietFrom until
   * quietUntil, e.g. 21 → 7 for the night. The same hour in both: no quiet time.
   */
  quietFrom: z.number().int().min(0).max(24).default(0),
  quietUntil: z.number().int().min(0).max(24).default(0),
  /**
   * Question of the day: one question a day, the one you are most likely to forget, on the
   * phone and in the main window. Answering it counts for today.
   */
  questionOfTheDay: z.boolean().default(true),
  /** XP for a right question of the day (no game is needed, so no in-game rewards). */
  questionOfTheDayXp: z.number().int().min(0).max(200).default(20),
  /**
   * Streak shields: a day without play keeps the streak when you did the short review
   * (the question of the day + quick follow-up questions).
   */
  streakShields: z.boolean().default(true),
  /** Questions in that short review, the question of the day included (5 = it + 4 more). */
  reviewQuestions: z.number().int().min(1).max(10).default(5),
  /**
   * A Windows notification once a day at this time ("18:30") when the question of the day is
   * still waiting. Empty = off.
   */
  dailyReminder: z
    .string()
    .regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/)
    .default(''),
  /** Talking to an NPC sometimes brings a fact: never, sometimes (1 in 3) or often (4 in 5). */
  npcFacts: z.enum(['off', 'sometimes', 'often']).default('sometimes'),
  /**
   * Boss breather: after this many deaths to the same boss, the companion offers a short break of
   * quick questions; most of them right = a shield at the start of the next try (0 = off).
   */
  bossBreatherDeaths: z.number().int().min(0).max(10).default(3),
  /** Quick questions in the boss breather. */
  bossBreatherQuestions: z.number().int().min(1).max(5).default(3),
  /** Shield seconds for the next try at the boss (0 = no shield, just the break). */
  bossBreatherShieldSeconds: z.number().int().min(0).max(15).default(10),
  /** Show a fact from your material while the game loads (games that support it). */
  factsOnLoading: z.boolean().default(true),
  /** Open the main window when the app starts (off: it waits next to the clock). */
  showWindowOnStart: z.boolean().default(true),
  /**
   * Download new versions from GitHub Releases in the background; they install when the app
   * quits (or with "Restart to update"). Sends no player data.
   */
  autoUpdate: z.boolean().default(true),
  // Accessibility (textScale above too).
  /** Stronger colours: solid dark cards, white text, a bright highlight. */
  highContrast: z.boolean().default(false),
  /** No sliding or fading cards. */
  reduceMotion: z.boolean().default(false),
  /**
   * A font made for easy reading (Atkinson Hyperlegible) for Latin letters in the app's windows;
   * Arabic keeps Noto Sans Arabic.
   */
  readableFont: z.boolean().default(false),
  /** How long the answer stays on screen after answering, in seconds. */
  feedbackSeconds: z.number().int().min(3).max(60).default(8),
  // Streamer mode (docs/USER-GUIDE.md): the streamer's Twitch chat plays along.
  /**
   * Streamer mode: viewers in your Twitch chat vote on each question by typing 1-4 (or A-D).
   * The app reads the public chat anonymously and posts nothing; scores last for the session.
   */
  streamerMode: z.boolean().default(false),
  /** Your Twitch channel: its name or its link (twitch.tv/name). */
  streamerChannel: z.string().max(100).default(''),
  /** Chat decides: when the time runs out and you did not answer, chat's top vote is the answer. */
  streamerChatDecides: z.boolean().default(false),
  /** Show the 3 viewers with the most right answers this session. */
  streamerTopChatters: z.boolean().default(true),
  /** With "chat decides" and no time limit: seconds chat has to vote. */
  streamerVoteSeconds: z.number().int().min(5).max(120).default(20),
  // Study race (docs/STUDY-RACE.md). The rules are the host's: they apply to everyone in the room.
  /** Your name in races (1 to 20 characters); empty = the player's name. */
  raceName: z.string().max(20).default(''),
  /** May this player join or host races? A parent PIN keeps it as set. */
  joinRacesAllowed: z.boolean().default(true),
  /** Race rule (when you host): right answers needed to win. */
  raceGoal: z.number().int().min(1).max(200).default(20),
  /** Race rule: minutes until the race ends on time (0 = no time limit). */
  raceTimeLimitMinutes: z.number().int().min(0).max(180).default(25),
  /** Race rule: cards a hand can hold. */
  raceHandSize: z.number().int().min(1).max(5).default(3),
  /** Race rule: sabotage cards (darkness, soul drain, heavy feet). Off: boosts only. */
  raceSabotages: z.boolean().default(true),
  /** Race rule: seconds between two sabotages from the same player. */
  raceSabotageCooldownSeconds: z.number().int().min(0).max(600).default(20),
  /** Race rule: a player can be hit at most once per this many seconds. */
  raceTargetCooldownSeconds: z.number().int().min(0).max(600).default(30),
  /** Race rule: answer a quick question to cancel a sabotage. */
  raceDefend: z.boolean().default(true),
  /** Race rule: seconds to answer the defend question. */
  raceDefendSeconds: z.number().int().min(3).max(60).default(10),
  /** Race rule: the last player gets 2 cards per right answer when 5 or more behind. */
  raceCatchUp: z.boolean().default(true),
  /** Race rule: a question every N seconds while none is on screen (0 = only the game's own moments). */
  raceAskEverySeconds: z.number().int().min(0).max(600).default(45),
  /** Port of the race room when you host on this network. */
  raceLanPort: z.number().int().min(1024).max(65535).default(47476),
  /**
   * Accept race players from any address, not only home networks and VPNs like Tailscale
   * (100.64.0.0/10). Only for other VPNs; never on public Wi-Fi.
   */
  raceLanAllowAny: z.boolean().default(false),
  /** Address of the online race relay (https://…). Empty: online races are off. */
  raceRelayUrl: z.string().max(200).default(''),
  /**
   * Settings for one game only, by game id (e.g. "hollow-knight"): any of the settings above.
   * With its own `preset`, a game starts from that template; otherwise from the main settings.
   */
  games: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
});
export type Settings = z.infer<typeof Settings>;

type Words = { ar: string; en: string };

export interface Template {
  name: Words;
  description: Words;
  settings: Partial<Settings>;
}

/**
 * Built-in templates, by goal: one choice for most players; every single setting stays
 * available (ADR 0008). `gentle` is the built-in defaults. New settings add their values here.
 */
export const TEMPLATES = {
  gentle: {
    name: { ar: 'تعلّم وأنت تستمتع', en: 'Learn while having fun' },
    description: {
      ar: 'أسئلة قليلة بعد الموت وعند المقعد، ومعلومات أثناء التحميل. الافتراضي.',
      en: 'A few questions after deaths and at benches, facts while loading. The default.',
    },
    settings: {},
  },
  student: {
    name: { ar: 'دراسة جادة', en: 'Serious study' },
    description: {
      ar: 'مراجعة عند البدء، درس قصير عند المقعد، وسؤال كل 10 دقائق.',
      en: 'A warm-up, a short lesson at benches, and a question every 10 minutes.',
    },
    settings: {
      cooldownSeconds: 20,
      askOnNewArea: true,
      askEveryMinutes: 10,
      warmUpQuestions: 3,
      homeworkMinutes: 10,
      lessonAtBench: true,
      factsOnLoading: true,
      hints: 1,
      whyChance: 40,
      studyBreakEveryMinutes: 25,
      studyBreakUnlock: 'right-answers',
      studyBreakAmount: 5,
      maxQuestionsPerHour: 30,
    },
  },
  exam: {
    name: { ar: 'استعداد للامتحان', en: 'Exam prep' },
    description: {
      ar: 'أسئلة كثيرة: كل 5 دقائق، قبل الزعماء، ومراجعة 5 أسئلة عند البدء.',
      en: 'Many questions: every 5 minutes, before bosses, and a 5-question warm-up.',
    },
    settings: {
      cooldownSeconds: 10,
      askOnNewArea: true,
      askBeforeBoss: true,
      askEveryMinutes: 5,
      warmUpQuestions: 5,
      lessonAtBench: true,
      factsOnLoading: true,
      studyBreakEveryMinutes: 25,
      studyBreakUnlock: 'minutes',
      studyBreakAmount: 5,
      answerSeconds: 30,
      maxQuestionsPerHour: 40,
      calmMaxWaitSeconds: 90,
    },
  },
  language: {
    name: { ar: 'تدريب على لغة', en: 'Language practice' },
    description: {
      ar: 'كلمات أثناء التحميل وأسئلة متكررة قصيرة، مع الصوت.',
      en: 'Words while loading and frequent short questions, with voice.',
    },
    settings: {
      cooldownSeconds: 15,
      askOnNewArea: true,
      askEveryMinutes: 8,
      warmUpQuestions: 3,
      factsOnLoading: true,
      npcFacts: 'often',
      voice: true,
      hints: 2,
      maxQuestionsPerHour: 30,
    },
  },
  child: {
    name: { ar: 'طفل (هادئ)', en: 'Child (calm)' },
    description: {
      ar: 'أسئلة أقل ومكافآت أكبر، بلا مؤقت، مع تلميحات، والصوت يقرأ الأسئلة.',
      en: 'Fewer questions and bigger rewards, no timer, hints, questions read aloud.',
    },
    settings: {
      cooldownSeconds: 45,
      currencyReward: 75,
      voice: true,
      textScale: 1.2,
      hints: 2,
      maxQuestionsPerHour: 12,
      calmAfterHitSeconds: 6,
      bossBreatherDeaths: 2,
    },
  },
  challenge: {
    name: { ar: 'تحدٍّ', en: 'Challenge' },
    description: {
      ar: 'أسئلة قبل الزعماء وفي المناطق الجديدة، ومكافآت أقل.',
      en: 'Questions before bosses and in new areas, smaller rewards.',
    },
    settings: {
      cooldownSeconds: 10,
      currencyReward: 30,
      askOnNewArea: true,
      askBeforeBoss: true,
      knowledgeBonus: true,
    },
  },
  hardcore: {
    name: { ar: 'صعب جداً', en: 'Hardcore' },
    description: {
      ar: 'كل شيء: بلا انتظار بين الأسئلة، وسؤال كل 5 دقائق.',
      en: 'Everything on: no wait between questions, a question every 5 minutes.',
    },
    settings: {
      cooldownSeconds: 0,
      currencyReward: 20,
      askOnNewArea: true,
      askBeforeBoss: true,
      askEveryMinutes: 5,
      warmUpQuestions: 5,
      answerSeconds: 20,
      maxQuestionsPerHour: 0,
      backOffOnSkip: false,
      calmFallback: 'ask',
      bossBreatherShieldSeconds: 0,
    },
  },
} satisfies Record<string, Template>;

export type PresetName = keyof typeof TEMPLATES;
export const PRESET_NAMES = Object.keys(TEMPLATES) as PresetName[];

/** Built-in template values by name (kept for callers that only need the values). */
export const PRESETS: Record<PresetName, Partial<Settings>> = Object.fromEntries(
  Object.entries(TEMPLATES).map(([name, t]) => [name, t.settings]),
) as Record<PresetName, Partial<Settings>>;

/** Keeps the valid fields of a settings object; reports the others through `log`. */
export function validSettings(
  raw: Record<string, unknown>,
  log: (message: string) => void = () => {},
  source = 'settings',
): Partial<Settings> {
  const valid: Record<string, unknown> = {};
  for (const key of Object.keys(Settings.shape) as Array<keyof Settings>) {
    if (raw[key] === undefined) continue;
    const field = Settings.shape[key].safeParse(raw[key]);
    if (field.success) valid[key] = field.data;
    else {
      log(
        `settings: ${source} invalid "${key}", using default (${JSON.stringify(DEFAULT_SETTINGS[key])})`,
      );
    }
  }
  return valid as Partial<Settings>;
}

export const DEFAULT_SETTINGS: Settings = Settings.parse({});

/** The active profile's settings file (see profiles.ts). */
export function settingsFile(): string {
  return join(profileDir(), 'settings.json');
}

/** What a new settings file contains: the preset, plus the settings no preset changes. */
function starterFile(): Record<string, unknown> {
  const { preset, xpBadge, questionScreen } = DEFAULT_SETTINGS;
  return { preset, xpBadge, questionScreen };
}

/**
 * Reads the settings in layers: built-in defaults → preset → values written in the file.
 * A missing file gives the defaults (and is created, so players can find and edit it).
 * A bad value falls back on its own and is reported through `log`: a typo must never stop
 * a play session or reset the other settings.
 */
export function loadSettings(
  file: string = settingsFile(),
  log: (message: string) => void = () => {},
  /** The game being played: its own settings (games.<id>) apply on top. */
  game?: string,
): Settings {
  if (!existsSync(file)) {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(starterFile(), null, 2)}\n`);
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
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    log(`settings: ${file} must be a JSON object; using the defaults`);
    return DEFAULT_SETTINGS;
  }

  // Keep only the values written in the file that are valid; report the others.
  const written = validSettings(data as Record<string, unknown>, log, file);
  const override = game ? gameSettings(written, game, log) : {};
  const name = override.preset ?? written.preset ?? DEFAULT_SETTINGS.preset;
  let template = templateSettings(name, log);
  if (!template) {
    log(`settings: unknown preset "${name}"; using "${DEFAULT_SETTINGS.preset}"`);
    if (override.preset) delete override.preset;
    else written.preset = DEFAULT_SETTINGS.preset;
    template = PRESETS.gentle;
  }
  // A game with its own template starts from it (the main values do not hide it); the
  // pack and the per-game table itself always come from the main settings.
  const base = override.preset
    ? {
        ...(written.packDir ? { packDir: written.packDir } : {}),
        ...(written.games ? { games: written.games } : {}),
      }
    : written;
  return Settings.parse({ ...template, ...base, ...override });
}

/** The valid settings written for one game (games.<id>), without nested games. */
export function gameSettings(
  written: Partial<Settings>,
  game: string,
  log: (message: string) => void = () => {},
): Partial<Settings> {
  const raw = written.games?.[game];
  if (!raw) return {};
  const valid = validSettings(raw, log, `settings for ${game}`);
  delete valid.games;
  return valid;
}

/** The values of a template: built-in, or the player's own (see templates.ts). */
function templateSettings(
  name: string,
  log: (message: string) => void,
): Partial<Settings> | undefined {
  if (name in PRESETS) return PRESETS[name as PresetName];
  const own = readOwnTemplate(name);
  return own ? validSettings(own.settings, log, `template ${name}`) : undefined;
}

/** JSON Schema of the settings, for generated forms (the app's settings window). */
export function settingsJsonSchema(): { properties: Record<string, Record<string, unknown>> } {
  return z.toJSONSchema(Settings) as { properties: Record<string, Record<string, unknown>> };
}

/** The values written in the settings file (not the defaults or the preset). */
export function readSettingsFile(file: string = settingsFile()): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
