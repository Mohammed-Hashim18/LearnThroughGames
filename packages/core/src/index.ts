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
  type AskOptions,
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
  type BackOffOptions,
  BUDGET_EXEMPT,
  type CalmDecision,
  CalmQueue,
  DEFAULT_BACK_OFF,
  DEFAULT_PACING,
  type PacingOptions,
  QuestionBudget,
  RollingWindow,
  SkipBackOff,
} from './pacing.ts';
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
export { type CardStore, QuestionScheduler } from './scheduler.ts';
export {
  canAnswerByVoice,
  matchSpokenAnswer,
  type SpokenAnswer,
  spokenPosition,
  spokenWords,
  VOICE_KINDS,
} from './voice.ts';
