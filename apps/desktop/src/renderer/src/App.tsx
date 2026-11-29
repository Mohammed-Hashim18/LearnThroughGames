import { canAnswerByVoice } from '@game-learning/core/voice';
import { format } from '@game-learning/locales';
import type {
  Answer,
  ChallengeMessage,
  ChatVotesMessage,
  FactMessage,
  FeedbackMessage,
  HintMessage,
  HubToClient,
  LessonMessage,
  RewardMessage,
  StateMessage,
  StudyBreakMessage,
} from '@game-learning/protocol';
import {
  BookOpen,
  CalendarDays,
  CircleCheck,
  Flame,
  Gift,
  Lightbulb,
  MessagesSquare,
  Mic,
  Star,
  Timer,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DisplaySettings,
  OverlayBridge,
  VoiceConfig,
  VoiceDownload,
  XpBadgeMode,
} from '../../shared/bridge.ts';
import { Companion } from './Companion.tsx';
import { isRtl, reasonText, t } from './i18n.ts';
import { Markdown } from './Markdown.tsx';
import { playSound } from './sounds.ts';
import { useCompanion } from './useCompanion.ts';
import { useVoice, type VoiceState, type VoiceTarget } from './voice/useVoice.ts';

declare global {
  interface Window {
    gameLearning: OverlayBridge & {
      onHotkey(listener: (key: number) => void): () => void;
      onXpBadge(listener: (mode: XpBadgeMode) => void): () => void;
      onToggleXpBadge(listener: () => void): () => void;
      onDisplay(listener: (display: DisplaySettings) => void): () => void;
      onVoiceConfig(listener: (config: VoiceConfig) => void): () => void;
      onVoiceHotkey(listener: () => void): () => void;
      onVoiceDownload(listener: (download: VoiceDownload) => void): () => void;
    };
  }
}

const bridge = window.gameLearning;
/** A stable function (props through contextBridge may be new objects on every access). */
const onHubMessage = (listener: (message: HubToClient) => void) => bridge.onMessage(listener);
const onVoiceDownload = (listener: (download: VoiceDownload) => void) =>
  bridge.onVoiceDownload(listener);
const sendAnswer = (challengeId: string, answer: Answer) => bridge.answer(challengeId, answer);
const FEEDBACK_SECONDS = 8;
/** More time to read when a lesson snippet is shown. */
const LEARN_MORE_SECONDS = 25;
const FACT_SECONDS = 8;

type Card =
  | { kind: 'lesson'; lesson: LessonMessage }
  | { kind: 'challenge'; challenge: ChallengeMessage; hint?: HintMessage }
  | {
      kind: 'feedback';
      challenge: ChallengeMessage;
      feedback: FeedbackMessage;
      rewards: RewardMessage[];
    };

export function App() {
  const [card, setCard] = useState<Card | undefined>();
  const [fact, setFact] = useState<FactMessage | undefined>();
  const [studyBreak, setStudyBreak] = useState<StudyBreakMessage | undefined>();
  const [state, setState] = useState<StateMessage | undefined>();
  /** Streamer mode: how Twitch chat votes on the question (with that question, for its choices). */
  const [chat, setChat] = useState<
    { votes: ChatVotesMessage; challenge: ChallengeMessage } | undefined
  >();
  const lastChallenge = useRef<ChallengeMessage | undefined>(undefined);
  // Start hidden until the main process says the player's preference.
  const [xpBadge, setXpBadge] = useState<XpBadgeMode>('never');
  const [xpHidden, setXpHidden] = useState(false);
  useEffect(() => bridge.onXpBadge(setXpBadge), []);
  useEffect(() => bridge.onToggleXpBadge(() => setXpHidden((hidden) => !hidden)), []);
  const [display, setDisplay] = useState<DisplaySettings>({
    highContrast: false,
    reduceMotion: false,
    feedbackSeconds: FEEDBACK_SECONDS,
    soundVolume: 0,
    companion: false,
    companionInGame: true,
  });
  useEffect(() => bridge.onDisplay(setDisplay), []);
  // The message listener is set up once; it reads the current volume through a ref.
  const soundVolume = useRef(0);
  soundVolume.current = display.soundVolume;
  const buddy = useCompanion(onHubMessage, {
    enabled: display.companion,
    inGame: display.companionInGame,
    reduceMotion: display.reduceMotion,
    questionOnScreen: card !== undefined,
  });

  // When the game draws questions itself (e.g. the Hollow Knight mod), the overlay stays out of
  // the way and only reads the question aloud: the game cannot play the pack's audio.
  const gameShowsQuestions = useRef(false);
  const voice = useRef<HTMLAudioElement | null>(null);
  /** In game mode: the question the game shows, so the player can still answer by voice. */
  const [gameQuestion, setGameQuestion] = useState<VoiceTarget | undefined>();

  useEffect(
    () =>
      bridge.onMessage((message: HubToClient) => {
        if (message.type === 'state') {
          setState(message);
          gameShowsQuestions.current = message.games.some((g) => g.showsChallenges === true);
          if (!gameShowsQuestions.current) setGameQuestion(undefined);
        }
        if (message.type === 'challenge') {
          lastChallenge.current = message;
          setChat((c) => (c && c.challenge.id !== message.id ? undefined : c));
        }
        if (message.type === 'chat.votes') {
          const challenge = lastChallenge.current;
          if (challenge?.id === message.challengeId) setChat({ votes: message, challenge });
        }
        if (message.type === 'challenge' && gameShowsQuestions.current) {
          setGameQuestion({ challenge: message, removedChoices: [] });
          voice.current?.pause();
          voice.current = message.audioUrl ? new Audio(message.audioUrl) : null;
          voice.current?.play().catch(() => {});
          return;
        }
        if (message.type === 'challenge') setCard({ kind: 'challenge', challenge: message });
        // Lessons and facts: the game shows them itself when it draws questions.
        if (message.type === 'lesson' && !gameShowsQuestions.current) {
          setCard({ kind: 'lesson', lesson: message });
        }
        if (message.type === 'fact' && !gameShowsQuestions.current) setFact(message);
        // Study break: the game pauses itself when it draws questions; otherwise the overlay
        // covers the screen until the break is over.
        if (message.type === 'break' && !gameShowsQuestions.current) {
          if (message.state === 'ended') {
            setStudyBreak(undefined);
            setFact({
              type: 'fact',
              id: message.id,
              language: message.language,
              text: t(message.language, 'breakOver'),
            });
          } else {
            setStudyBreak(message);
          }
        }
        if (message.type === 'hint') {
          setGameQuestion((q) =>
            q?.challenge.id === message.challengeId
              ? { ...q, removedChoices: message.removeChoices }
              : q,
          );
          setCard((c) =>
            c?.kind === 'challenge' && c.challenge.id === message.challengeId
              ? { ...c, hint: message }
              : c,
          );
        }
        if (message.type === 'feedback') {
          // Stop reading the question once it is answered, so the voice never talks over the
          // feedback or the next question.
          voice.current?.pause();
          voice.current = null;
          setGameQuestion((q) => (q?.challenge.id === message.challengeId ? undefined : q));
          playSound(message.correct ? 'correct' : 'wrong', soundVolume.current);
        }
        if (message.type === 'reward' && message.status === 'applied') {
          playSound('reward', soundVolume.current);
        }
        if (message.type === 'feedback') {
          setCard((c) =>
            c?.kind === 'challenge' && c.challenge.id === message.challengeId
              ? { kind: 'feedback', challenge: c.challenge, feedback: message, rewards: [] }
              : c,
          );
        }
        if (message.type === 'reward') {
          setCard((c) =>
            c?.kind === 'feedback' && c.challenge.id === message.challengeId
              ? { ...c, rewards: [...c.rewards, message] }
              : c,
          );
        }
      }),
    [],
  );

  // The chat panel stays a while after the answer (as long as the feedback), then goes.
  useEffect(() => {
    if (!chat?.votes.result) return;
    const timer = setTimeout(() => setChat(undefined), display.feedbackSeconds * 1000);
    return () => clearTimeout(timer);
  }, [chat, display.feedbackSeconds]);

  // Voice answers: to the question card on screen, or (game mode) to the question the game shows.
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig>({
    enabled: false,
    model: 'base',
    hotkey: '',
    testSeam: false,
  });
  useEffect(() => bridge.onVoiceConfig(setVoiceConfig), []);
  const voiceTarget = useRef<VoiceTarget | undefined>(undefined);
  voiceTarget.current =
    card?.kind === 'challenge'
      ? { challenge: card.challenge, removedChoices: card.hint?.removeChoices ?? [] }
      : card === undefined
        ? gameQuestion
        : undefined;
  const speech = useVoice(voiceConfig, voiceTarget, sendAnswer, onVoiceDownload);
  const voiceReady =
    voiceConfig.enabled &&
    voiceTarget.current !== undefined &&
    canAnswerByVoice(voiceTarget.current.challenge.view.kind);
  useEffect(() => bridge.setVoiceReady(voiceReady), [voiceReady]);
  const listen = useRef(speech.listen);
  listen.current = speech.listen;
  useEffect(() => bridge.onVoiceHotkey(() => void listen.current()), []);

  // Clicks and number keys go to the overlay only while a card (or a study break) is on screen.
  useEffect(
    () => bridge.setInteractive(card !== undefined || studyBreak !== undefined),
    [card, studyBreak],
  );

  const answer = useCallback(
    (value: Answer) => {
      if (card?.kind === 'challenge') bridge.answer(card.challenge.id, value);
    },
    [card],
  );

  // Ordering and matching cards pick items with number keys; they register their handler here.
  const pickWithKey = useRef<((key: number) => void) | null>(null);

  useEffect(
    () =>
      bridge.onHotkey((key) => {
        if (card?.kind === 'feedback') return setCard(undefined);
        if (card?.kind === 'lesson') {
          bridge.lessonDone(card.lesson.id);
          return setCard(undefined);
        }
        if (card?.kind !== 'challenge') return;
        if (key === HINT_KEY) return askHint(card);
        const { view } = card.challenge;
        if (view.kind === 'true-false') {
          if (key === 1 || key === 2) answer({ kind: 'boolean', value: key === 1 });
        } else if (view.kind === 'multiple-choice') {
          const removed = card.hint?.removeChoices ?? [];
          if (key <= view.choices.length && !removed.includes(key - 1)) {
            answer({ kind: 'choice', index: key - 1 });
          }
        } else {
          pickWithKey.current?.(key);
        }
      }),
    [card, answer],
  );

  // A fact stays a few seconds and never takes clicks or keys.
  useEffect(() => {
    if (!fact) return;
    const timer = setTimeout(() => setFact(undefined), FACT_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [fact]);

  useEffect(() => {
    if (card?.kind !== 'feedback') return;
    const base = display.feedbackSeconds;
    const seconds = card.feedback.learnMore ? Math.max(LEARN_MORE_SECONDS, base) : base;
    const timer = setTimeout(() => setCard(undefined), seconds * 1000);
    return () => clearTimeout(timer);
  }, [card, display.feedbackSeconds]);

  const language =
    card?.kind === 'lesson'
      ? card.lesson.language
      : (card?.challenge.language ?? studyBreak?.language ?? fact?.language ?? 'ar');
  return (
    <div
      className={`stage${display.highContrast ? ' contrast' : ''}${display.reduceMotion ? ' still' : ''}`}
      dir={isRtl(language) ? 'rtl' : 'ltr'}
      lang={language}
    >
      {state && showXpBadge(xpBadge, xpHidden, card !== undefined) && (
        <div className="hud">
          <Star size="1em" aria-hidden className="icon" /> {state.xp} {t(language, 'xp')}
          {state.streak > 1 && (
            <>
              {' · '}
              <Flame size="1em" aria-hidden className="icon" /> {state.streak}{' '}
              {t(language, 'streak')}
            </>
          )}
          {state.today && (
            <>
              {' · '}
              <CalendarDays size="1em" aria-hidden className="icon" />{' '}
              {Math.min(state.today.answered, state.today.goal)}/{state.today.goal}
              {state.today.answered >= state.today.goal ? ' ✓' : ''}
            </>
          )}
        </div>
      )}
      {studyBreak && (
        <div className="study-break">
          <div className="study-break-box">
            <div className="prompt">{t(language, 'breakTitle')}</div>
            <div>
              {t(language, `break.${studyBreak.unlock}`)
                .replace('{done}', String(studyBreak.done))
                .replace('{needed}', String(studyBreak.needed))}
            </div>
            {studyBreak.skippable && (
              <button
                type="button"
                className="later"
                onClick={() => {
                  bridge.skipBreak(studyBreak.id);
                  setStudyBreak(undefined);
                }}
              >
                {t(language, 'breakSkip')}
              </button>
            )}
          </div>
        </div>
      )}
      {buddy.visible && (
        <Companion
          mood={buddy.mood}
          costume={buddy.costume}
          entrance={buddy.entrance}
          line={buddy.line}
          intro={buddy.intro}
          rtl={isRtl(buddy.language)}
        />
      )}
      {/* The companion tells the fact in its bubble when it is on screen; else the banner. */}
      {fact && !card && !(buddy.visible && buddy.factId === fact.id) && (
        <div className="fact enter">
          <Lightbulb size="1em" aria-hidden className="icon" /> {fact.text}
          {fact.source && <small> · {fact.source}</small>}
        </div>
      )}
      {card?.kind === 'lesson' && (
        <div className="card enter">
          <div className="reason">{reasonText(language, card.lesson.reason)}</div>
          <div className="prompt">
            <BookOpen size="1em" aria-hidden className="icon" /> {card.lesson.title}
          </div>
          <Markdown text={card.lesson.body} />
          <div className="footer">
            <span />
            <button
              type="button"
              className="choice submit"
              onClick={() => {
                bridge.lessonDone(card.lesson.id);
                setCard(undefined);
              }}
            >
              {t(language, 'continue')}
            </button>
          </div>
        </div>
      )}
      {chat && <ChatPanel key={chat.challenge.id} votes={chat.votes} challenge={chat.challenge} />}
      {(speech.state.phase !== 'idle' || speech.state.download) && (
        <VoiceBadge state={speech.state} />
      )}
      {card?.kind === 'challenge' && (
        <ChallengeCard
          challenge={card.challenge}
          hint={card.hint}
          voice={
            voiceConfig.enabled
              ? {
                  hotkey: voiceConfig.hotkey,
                  busy: speech.state.phase === 'listening' || speech.state.phase === 'thinking',
                  onListen: () => void speech.listen(),
                }
              : undefined
          }
          onHint={() => askHint(card)}
          onAnswer={answer}
          pickWithKey={pickWithKey}
          onLater={() => {
            bridge.dismiss(card.challenge.id);
            setCard(undefined);
          }}
        />
      )}
      {card?.kind === 'feedback' && (
        <FeedbackCard
          challenge={card.challenge}
          feedback={card.feedback}
          rewards={card.rewards}
          onClose={() => setCard(undefined)}
        />
      )}
    </div>
  );
}

/** The hotkey for "hint" (the main process sends it as key 0, see ANSWER_KEYS). */
const HINT_KEY = 0;

function askHint(card: { challenge: ChallengeMessage; hint?: HintMessage }) {
  const left = card.hint ? card.hint.remaining : (card.challenge.hints ?? 0);
  if (left > 0) bridge.hint(card.challenge.id);
}

function options(challenge: ChallengeMessage): { label: string; answer: Answer }[] {
  const { view } = challenge;
  if (view.kind === 'multiple-choice') {
    return view.choices.map((label, index) => ({ label, answer: { kind: 'choice', index } }));
  }
  if (view.kind !== 'true-false') return [];
  return [
    { label: t(challenge.language, 'true'), answer: { kind: 'boolean', value: true } },
    { label: t(challenge.language, 'false'), answer: { kind: 'boolean', value: false } },
  ];
}

function sameAnswer(a: Answer, b: Answer) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Listening, understanding, what was heard, or "didn't catch that". */
function VoiceBadge(props: { state: VoiceState }) {
  const { phase, heard, download, language } = props.state;
  const text =
    phase === 'listening'
      ? t(language, 'voiceListening')
      : phase === 'thinking'
        ? t(language, 'voiceThinking')
        : phase === 'loading'
          ? t(language, 'voiceLoading')
          : phase === 'heard'
            ? `${t(language, 'voiceHeard')}: “${heard ?? ''}”`
            : phase === 'missed'
              ? `${t(language, 'voiceMissed')}${heard ? ` (“${heard}”)` : ''}`
              : phase === 'error'
                ? t(language, 'voiceError')
                : '';
  const mb = (bytes: number) => Math.round(bytes / 1e6);
  return (
    <div className={`voice-badge ${phase}`} role="status" aria-live="polite">
      <Mic size="1em" aria-hidden className="icon" /> {text}
      {download && (
        <small>
          {text ? ' · ' : ''}
          {t(language, 'voiceDownloading')
            .replace('{done}', String(mb(download.received)))
            .replace('{total}', String(mb(download.total)))}
        </small>
      )}
    </div>
  );
}

function ChallengeCard(props: {
  challenge: ChallengeMessage;
  hint: HintMessage | undefined;
  /** Voice answers are on. */
  voice?: { hotkey: string; busy: boolean; onListen: () => void } | undefined;
  onHint: () => void;
  onAnswer: (answer: Answer) => void;
  onLater: () => void;
  pickWithKey: { current: ((key: number) => void) | null };
}) {
  const { challenge } = props;
  const lang = challenge.language;
  const audio = useRef<HTMLAudioElement | null>(null);

  // Read the question aloud when it appears; stop when the card goes away.
  useEffect(() => {
    if (!challenge.audioUrl) return;
    const player = new Audio(challenge.audioUrl);
    audio.current = player;
    player.play().catch(() => {});
    return () => {
      player.pause();
      audio.current = null;
    };
  }, [challenge.audioUrl]);

  // Countdown when the question has a time limit (the hub decides when time is up).
  const [left, setLeft] = useState(challenge.timeLimitSeconds);
  useEffect(() => {
    const limit = challenge.timeLimitSeconds;
    if (!limit) return;
    const started = Date.now();
    setLeft(limit);
    const timer = setInterval(
      () => setLeft(Math.max(0, limit - Math.floor((Date.now() - started) / 1000))),
      250,
    );
    return () => clearInterval(timer);
  }, [challenge.timeLimitSeconds]);

  const removed = props.hint?.removeChoices ?? [];
  const hintsLeft = props.hint ? props.hint.remaining : (challenge.hints ?? 0);

  const replay = () => {
    if (!audio.current) return;
    audio.current.currentTime = 0;
    audio.current.play().catch(() => {});
  };

  return (
    <div className="card enter">
      <div className="reason">
        {reasonText(lang, challenge.reason)}
        {challenge.audioUrl && (
          <button
            type="button"
            className="replay"
            onClick={replay}
            aria-label={t(lang, 'listen')}
            title={t(lang, 'listen')}
          >
            <Volume2 size="1em" aria-hidden className="icon" />
          </button>
        )}
      </div>
      {challenge.timeLimitSeconds !== undefined && left !== undefined && (
        <div className="timer">
          <div style={{ width: `${(100 * left) / challenge.timeLimitSeconds}%` }} />
          <span>
            <Timer size="1em" aria-hidden className="icon" /> {left}
          </span>
        </div>
      )}
      <div className="prompt">{challenge.view.prompt}</div>
      {challenge.view.kind === 'typed' ? (
        <TypedAnswer language={lang} onAnswer={props.onAnswer} />
      ) : challenge.view.kind === 'ordering' ? (
        <PickInOrder
          language={lang}
          items={challenge.view.items}
          pickWithKey={props.pickWithKey}
          onDone={(items) => props.onAnswer({ kind: 'order', items })}
        />
      ) : challenge.view.kind === 'matching' ? (
        <PickInOrder
          language={lang}
          items={challenge.view.right}
          slots={challenge.view.left}
          pickWithKey={props.pickWithKey}
          onDone={(right) => props.onAnswer({ kind: 'pairs', right })}
        />
      ) : (
        <div className="choices">
          {options(challenge).map((option, i) => (
            <button
              type="button"
              key={option.label}
              className={`choice ${removed.includes(i) && challenge.view.kind === 'multiple-choice' ? 'removed' : ''}`}
              disabled={removed.includes(i) && challenge.view.kind === 'multiple-choice'}
              onClick={() => props.onAnswer(option.answer)}
            >
              <span className="key">{i + 1}</span>
              {option.label}
            </button>
          ))}
        </div>
      )}
      {props.hint?.text && (
        <div className="hint-box">
          <Lightbulb size="1em" aria-hidden className="icon" />{' '}
          {props.hint.title && <strong>{props.hint.title}: </strong>}
          <Markdown text={props.hint.text} />
        </div>
      )}
      <div className="footer">
        <span className="offer">
          <Gift size="1em" aria-hidden className="icon" />{' '}
          {challenge.offer.map((o) => `${o.amount} ${t(lang, o.name)}`).join(' + ')}
        </span>
        {hintsLeft > 0 && (
          <button
            type="button"
            className="later ask-hint"
            onClick={props.onHint}
            title={t(lang, 'hintCost')}
          >
            <Lightbulb size="1em" aria-hidden className="icon" /> {t(lang, 'hint')} (H) ·{' '}
            {hintsLeft}
          </button>
        )}
        {props.voice && canAnswerByVoice(challenge.view.kind) && (
          <button
            type="button"
            className={`later mic${props.voice.busy ? ' busy' : ''}`}
            onClick={props.voice.onListen}
            title={t(lang, 'voiceHow').replace('{hotkey}', props.voice.hotkey)}
          >
            <Mic size="1em" aria-hidden className="icon" /> {t(lang, 'voiceAnswer')}
            {props.voice.hotkey ? ` (${props.voice.hotkey})` : ''}
          </button>
        )}
        <button type="button" className="later" onClick={props.onLater}>
          {t(lang, 'later')}
        </button>
      </div>
      {props.voice && !canAnswerByVoice(challenge.view.kind) && (
        <div className="hint">{t(lang, 'voiceOtherKinds')}</div>
      )}
      {(challenge.view.kind === 'multiple-choice' || challenge.view.kind === 'true-false') && (
        <div className="hint">{t(lang, 'keys')}</div>
      )}
    </div>
  );
}

function FeedbackCard(props: {
  challenge: ChallengeMessage;
  feedback: FeedbackMessage;
  rewards: RewardMessage[];
  onClose: () => void;
}) {
  const { challenge, feedback } = props;
  const lang = challenge.language;
  const right = answerLabel(challenge, feedback.correctAnswer);
  return (
    <div className={`card enter ${feedback.correct ? 'good' : 'bad'}`}>
      <div className="verdict">
        {feedback.correct ? (
          <>
            <CircleCheck size="1em" aria-hidden className="icon" /> {t(lang, 'correct')}
          </>
        ) : feedback.timedOut ? (
          <>
            <Timer size="1em" aria-hidden className="icon" /> {t(lang, 'timeUp')}
          </>
        ) : (
          <>
            <Lightbulb size="1em" aria-hidden className="icon" /> {t(lang, 'wrong')}
          </>
        )}
      </div>
      {!feedback.correct && right && (
        <div className="right-answer">
          {t(lang, 'rightAnswer')}: <strong>{right}</strong>
        </div>
      )}
      <div className="explanation">{feedback.explanation}</div>
      {feedback.learnMore && (
        <div className="learn-more">
          <div className="learn-more-title">
            <BookOpen size="1em" aria-hidden className="icon" /> {t(lang, 'learnMore')}:{' '}
            {feedback.learnMore.title}
          </div>
          <Markdown text={feedback.learnMore.body} />
        </div>
      )}
      {(feedback.rewards.length > 0 || props.rewards.length > 0) && (
        <div className="rewards">
          {feedback.rewards.map((r) => (
            <span key={r.name}>
              +{r.amount} {t(lang, r.name)}
            </span>
          ))}
          {props.rewards.map((r) => (
            <span key={r.name}>
              +{r.amount} {t(lang, r.name)} {t(lang, r.status)}
            </span>
          ))}
        </div>
      )}
      <button type="button" className="continue" onClick={props.onClose}>
        {t(lang, 'continue')}
      </button>
    </div>
  );
}

/**
 * Streamer mode: what the streamer's Twitch chat votes, next to the question (also when the game
 * shows the question itself). Only for fun: the player's own answer is the one that counts.
 */
function ChatPanel(props: { votes: ChatVotesMessage; challenge: ChallengeMessage }) {
  const { votes, challenge } = props;
  const lang = challenge.language;
  const labels = options(challenge).map((o) => o.label);
  const total = votes.counts.reduce((a, b) => a + b, 0);
  const left = useCountdown(votes.decides && !votes.result ? votes.decideSeconds : undefined);
  const keys =
    labels.length === 2
      ? '1/2 · A/B'
      : `1-${labels.length} · A-${String.fromCharCode(64 + labels.length)}`;
  const result = votes.result;
  return (
    <div className="chat-panel enter" aria-live="polite">
      <div className="chat-title">
        <MessagesSquare size="1em" aria-hidden className="icon" /> {t(lang, 'chatSays')}
        <small> · twitch.tv/{votes.channel}</small>
      </div>
      {votes.status !== 'connected' && (
        <div className="chat-status">
          {t(
            lang,
            votes.status === 'connecting'
              ? 'chatConnecting'
              : votes.status === 'not-found'
                ? 'chatNotFound'
                : 'chatOffline',
          )}
        </div>
      )}
      {labels.map((label, i) => {
        const count = votes.counts[i] ?? 0;
        const percent = total > 0 ? Math.round((100 * count) / total) : 0;
        const majority = result?.majority === i;
        return (
          <div key={label} className={`chat-bar${majority ? ' top' : ''}`}>
            <div className="chat-fill" style={{ width: `${percent}%` }} />
            <span className="chat-label">
              <span className="key">{i + 1}</span> {label}
            </span>
            <span className="chat-count">
              {count} · {percent}%
            </span>
          </div>
        );
      })}
      <div className="chat-line">
        {result ? (
          <strong className={result.right ? 'chat-right' : 'chat-wrong'}>
            {result.majority === undefined
              ? t(lang, 'chatNoVotes')
              : t(lang, result.right ? 'chatRight' : 'chatWrong')}
            {result.decided ? ` · ${t(lang, 'chatDecided')}` : ''}
          </strong>
        ) : (
          <>
            {format(t(lang, 'chatHow'), { keys })} ·{' '}
            {format(t(lang, 'chatVotes'), { count: votes.voters })}
            {left !== undefined && <> · {format(t(lang, 'chatDecidesIn'), { seconds: left })}</>}
          </>
        )}
      </div>
      <div className="chat-line">
        {format(t(lang, 'chatScore'), votes.score)}
        {votes.top && votes.top.length > 0 && (
          <>
            {' · '}
            {t(lang, 'chatTop')}: {votes.top.map((c) => `${c.name} (${c.right})`).join(', ')}
          </>
        )}
      </div>
    </div>
  );
}

/** Seconds left from `seconds` (counts down once per second); undefined when there is none. */
function useCountdown(seconds: number | undefined): number | undefined {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    if (seconds === undefined) return;
    const started = Date.now();
    const timer = setInterval(
      () => setLeft(Math.max(0, Math.ceil(seconds - (Date.now() - started) / 1000))),
      250,
    );
    return () => clearInterval(timer);
  }, [seconds]);
  return left;
}

function showXpBadge(mode: XpBadgeMode, hiddenByHotkey: boolean, questionOnScreen: boolean) {
  if (hiddenByHotkey) return false;
  return mode === 'always' || (mode === 'with-questions' && questionOnScreen);
}

/** The right answer as text, for the feedback card. */
function answerLabel(challenge: ChallengeMessage, answer: Answer): string | undefined {
  const { view } = challenge;
  if (answer.kind === 'text') return answer.value;
  if (answer.kind === 'order') return answer.items.join(isRtl(challenge.language) ? ' ← ' : ' → ');
  if (answer.kind === 'pairs' && view.kind === 'matching') {
    return view.left.map((left, i) => `${left}: ${answer.right[i] ?? ''}`).join(' · ');
  }
  return options(challenge).find((o) => sameAnswer(o.answer, answer))?.label;
}

/** Typed answer: takes the keyboard while it is on screen, gives it back after. */
function TypedAnswer(props: { language: string; onAnswer: (answer: Answer) => void }) {
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    bridge.setKeyboard(true);
    input.current?.focus();
    return () => bridge.setKeyboard(false);
  }, []);
  const submit = () => {
    if (value.trim()) props.onAnswer({ kind: 'text', value: value.trim() });
  };
  return (
    <form
      className="typed"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <input
        ref={input}
        className="typed-input"
        value={value}
        maxLength={200}
        placeholder={t(props.language, 'typeHere')}
        onChange={(e) => setValue(e.target.value)}
        dir="auto"
      />
      <button type="submit" className="choice submit">
        {t(props.language, 'submit')}
      </button>
      <div className="hint">{t(props.language, 'typeKeys')}</div>
    </form>
  );
}

/**
 * Ordering (no slots): pick every item in the right order.
 * Matching (slots = left items): for each left item in turn, pick its partner.
 * Number keys pick the n-th remaining item.
 */
function PickInOrder(props: {
  language: string;
  items: string[];
  slots?: string[];
  pickWithKey: { current: ((key: number) => void) | null };
  onDone: (picked: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const remaining = props.items.filter((item) => !picked.includes(item));
  const total = props.slots?.length ?? props.items.length;
  const { onDone, pickWithKey } = props;

  const pick = useCallback(
    (item: string) => {
      setPicked((current) => {
        if (current.includes(item)) return current;
        const next = [...current, item];
        if (next.length === total) onDone(next);
        return next;
      });
    },
    [onDone, total],
  );

  useEffect(() => {
    pickWithKey.current = (key) => {
      const item = remaining[key - 1];
      if (item) pick(item);
    };
    return () => {
      pickWithKey.current = null;
    };
  }, [pickWithKey, remaining, pick]);

  const slot = props.slots?.[picked.length];
  return (
    <div className="pick">
      {props.slots ? (
        <div className="pairs">
          {props.slots.map((left, i) => (
            <div key={left} className={`pair ${i === picked.length ? 'current' : ''}`}>
              <span>{left}</span>
              <span className="arrow">{isRtl(props.language) ? '←' : '→'}</span>
              <span>{picked[i] ?? (i === picked.length ? '?' : '')}</span>
            </div>
          ))}
        </div>
      ) : (
        <ol className="picked">
          {picked.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      )}
      <div className="hint">
        {slot ? `${slot}: ${t(props.language, 'matchHint')}` : t(props.language, 'orderHint')}
      </div>
      <div className="choices">
        {remaining.map((item, i) => (
          <button type="button" key={item} className="choice" onClick={() => pick(item)}>
            <span className="key">{i + 1}</span>
            {item}
          </button>
        ))}
      </div>
      {picked.length > 0 && picked.length < total && (
        <button type="button" className="later" onClick={() => setPicked(picked.slice(0, -1))}>
          {t(props.language, 'undo')}
        </button>
      )}
    </div>
  );
}
