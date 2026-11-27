export {
  CHECK_SIZE,
  type CheckFile,
  type CheckResult,
  type CheckSummary,
  checkReport,
  pickCheckQuestions,
  summarizeChecks,
} from './check.ts';
export {
  Engine,
  type EngineOptions,
  inQuietHours,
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
  SecondChance,
  TimedQuestions,
  WarmUp,
} from './mechanics.ts';
export {
  type AnswerStats,
  addAnswer,
  addDay,
  addPlayTime,
  answerText,
  buildReport,
  CERTIFICATE_SHARE,
  type DayStats,
  dayKey,
  dayStreak,
  earnedCertificates,
  type FactReport,
  type FactStatus,
  type LessonReport,
  lastDays,
  type Mistake,
  mistakes,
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
