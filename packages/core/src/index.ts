export {
  Engine,
  type EngineOptions,
  knowledgeMultiplier,
  type LiveEngineOptions,
  learnMoreFor,
  MemoryProgressStore,
  type Outbound,
  type ProgressStore,
  type RewardRules,
  type StudyBreakOptions,
} from './engine.ts';
export { correctAnswer, isCorrect, normalizeText, textMatches, toView } from './grading.ts';
export { type HintStep, hintSteps } from './hints.ts';
export {
  BenchLesson,
  DeathRecovery,
  type DeathRecoveryOptions,
  EventQuestions,
  type EventQuestionsOptions,
  LoadingFacts,
  type Mechanic,
  type MechanicContext,
  NpcFacts,
  TimedQuestions,
  WarmUp,
} from './mechanics.ts';
export {
  type AnswerStats,
  addAnswer,
  addDay,
  addPlayTime,
  buildReport,
  type DayStats,
  dayKey,
  dayStreak,
  type FactReport,
  type FactStatus,
  type LessonReport,
  lastDays,
  type ProgressReport,
  type ReportInput,
} from './report.ts';
export {
  BOSS_SHIELD_SECONDS,
  DEFAULT_MOMENT_REWARDS,
  FULL_SOUL,
  HK_EFFECTS,
  MAX_LIFEBLOOD_MASKS,
  MOMENTS,
  type MomentRewardSettings,
  type MomentRewardTable,
  momentRewardTable,
  POWER_SHIELD_SECONDS,
  type RewardItem,
  rewardsFor,
  SPELL_SOUL,
} from './rewards.ts';
export { type CardStore, QuestionScheduler } from './scheduler.ts';
export {
  canAnswerByVoice,
  matchSpokenAnswer,
  type SpokenAnswer,
  spokenPosition,
  spokenWords,
  VOICE_KINDS,
} from './voice.ts';
