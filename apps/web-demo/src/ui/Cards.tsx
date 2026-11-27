import type {
  Answer,
  ChallengeMessage,
  FeedbackMessage,
  HintMessage,
  LessonMessage,
  RewardMessage,
} from '@game-learning/protocol';
import { BadgeCheck, BookOpen, CircleCheck, Gift, Lightbulb, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isRtl, reasonText, t } from '../text.ts';
import { Markdown } from './Markdown.tsx';

// Question, lesson and feedback cards, adapted from the desktop overlay
// (apps/desktop/src/renderer/src/App.tsx): same look, same keys, web input instead of hotkeys.

export type Card =
  | { kind: 'lesson'; lesson: LessonMessage }
  | { kind: 'challenge'; challenge: ChallengeMessage; hint?: HintMessage }
  | {
      kind: 'feedback';
      challenge: ChallengeMessage;
      feedback: FeedbackMessage;
      rewards: RewardMessage[];
    };

export interface CardActions {
  /** `sure`: the player pressed "I'm sure" first (double reward when right). */
  answer(challengeId: string, answer: Answer, sure?: boolean): void;
  hint(challengeId: string): void;
  lessonDone(lessonId: string): void;
  dismiss(challengeId: string): void;
  close(): void;
}

export function CardView({ card, actions }: { card: Card; actions: CardActions }) {
  // Ordering and matching cards pick items with number keys; they register their handler here.
  const pickWithKey = useRef<((key: number) => void) | null>(null);

  const askHint = useCallback(() => {
    if (card.kind !== 'challenge') return;
    const left = card.hint ? card.hint.remaining : (card.challenge.hints ?? 0);
    if (left > 0) actions.hint(card.challenge.id);
  }, [card, actions]);

  // "I'm sure", chosen before answering (S key or the button); fresh for every question.
  const [sure, setSure] = useState(false);
  const challengeId = card.kind === 'challenge' ? card.challenge.id : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the question changes
  useEffect(() => setSure(false), [challengeId]);

  const answer = useCallback(
    (value: Answer) => {
      if (card.kind === 'challenge') actions.answer(card.challenge.id, value, sure);
    },
    [card, actions, sure],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement;
      if (card.kind === 'feedback' || card.kind === 'lesson') {
        if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Escape') return;
        e.preventDefault();
        // Close first: the lesson's question opens at once (same tick) and must stay.
        actions.close();
        if (card.kind === 'lesson') actions.lessonDone(card.lesson.id);
        return;
      }
      if (typing) return;
      if (e.key === 'Escape') {
        actions.dismiss(card.challenge.id);
        actions.close();
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        askHint();
        return;
      }
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setSure((s) => !s);
        return;
      }
      const key = Number(e.key);
      if (!Number.isInteger(key) || key < 1 || key > 9) return;
      e.preventDefault();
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
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, actions, answer, askHint]);

  if (card.kind === 'lesson') {
    const language = card.lesson.language;
    return (
      <div className="card enter lesson" data-testid="lesson-card">
        <div className="reason">{reasonText(language, card.lesson.reason)}</div>
        <div className="prompt">
          <BookOpen size="1em" aria-hidden className="icon" /> {card.lesson.title}
        </div>
        <div className="lesson-body">
          <Markdown text={card.lesson.body} />
        </div>
        <div className="footer">
          <span />
          <button
            type="button"
            className="choice submit"
            onClick={() => {
              actions.close();
              actions.lessonDone(card.lesson.id);
            }}
          >
            {t(language, 'continue')}
          </button>
        </div>
      </div>
    );
  }
  if (card.kind === 'challenge') {
    return (
      <ChallengeCard
        challenge={card.challenge}
        hint={card.hint}
        onHint={askHint}
        onAnswer={answer}
        sure={sure}
        onSure={() => setSure((s) => !s)}
        pickWithKey={pickWithKey}
        onLater={() => {
          actions.dismiss(card.challenge.id);
          actions.close();
        }}
      />
    );
  }
  return (
    <FeedbackCard
      challenge={card.challenge}
      feedback={card.feedback}
      rewards={card.rewards}
      onClose={actions.close}
    />
  );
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

function ChallengeCard(props: {
  challenge: ChallengeMessage;
  hint: HintMessage | undefined;
  onHint: () => void;
  onAnswer: (answer: Answer) => void;
  sure: boolean;
  onSure: () => void;
  onLater: () => void;
  pickWithKey: { current: ((key: number) => void) | null };
}) {
  const { challenge } = props;
  const lang = challenge.language;
  const audio = useRef<HTMLAudioElement | null>(null);

  // Read the question aloud when the build has voice files; stop when the card goes away.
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

  const removed = props.hint?.removeChoices ?? [];
  const hintsLeft = props.hint ? props.hint.remaining : (challenge.hints ?? 0);

  return (
    <div className="card enter" data-testid="question-card" data-kind={challenge.view.kind}>
      <div className="reason">
        {reasonText(lang, challenge.reason)}
        {challenge.audioUrl && (
          <button
            type="button"
            className="replay"
            onClick={() => {
              if (!audio.current) return;
              audio.current.currentTime = 0;
              audio.current.play().catch(() => {});
            }}
            aria-label={t(lang, 'listen')}
            title={t(lang, 'listen')}
          >
            <Volume2 size="1em" aria-hidden className="icon" />
          </button>
        )}
      </div>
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
          {options(challenge).map((option, i) => {
            const gone = removed.includes(i) && challenge.view.kind === 'multiple-choice';
            return (
              <button
                type="button"
                key={option.label}
                className={`choice ${gone ? 'removed' : ''}`}
                disabled={gone}
                onClick={() => props.onAnswer(option.answer)}
              >
                <span className="key">{i + 1}</span>
                {option.label}
              </button>
            );
          })}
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
        <span className="actions">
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
          <button
            type="button"
            className={`later sure${props.sure ? ' on' : ''}`}
            aria-pressed={props.sure}
            onClick={props.onSure}
            title={t(lang, 'sureHelp')}
            data-testid="sure"
          >
            <BadgeCheck size="1em" aria-hidden className="icon" /> {t(lang, 'sure')} (S)
          </button>
          <button type="button" className="later" onClick={props.onLater}>
            {t(lang, 'later')}
          </button>
        </span>
      </div>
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
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <div
      className={`card enter ${feedback.correct ? 'good' : 'bad'}`}
      data-testid="feedback-card"
      data-correct={feedback.correct}
    >
      <div className="verdict">
        {feedback.correct ? (
          <>
            <CircleCheck size="1em" aria-hidden className="icon" /> {t(lang, 'correct')}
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
      {feedback.sure && (
        <div className={`sure-note${feedback.correct ? ' good' : ''}`} data-testid="sure-note">
          <BadgeCheck size="1em" aria-hidden className="icon" />{' '}
          {t(lang, feedback.correct ? 'sureRight' : 'sureWrong')}
        </div>
      )}
      <div className="explanation">{feedback.explanation}</div>
      {feedback.tip && (
        <div className="memory-tip" data-testid="memory-tip">
          <span className="memory-tip-title">
            <Lightbulb size="1em" aria-hidden className="icon" /> {t(lang, 'tip')}
          </span>{' '}
          {feedback.tip}
        </div>
      )}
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
            <span key={r.name} className="reward-chip">
              +{r.amount} {t(lang, r.name)}
            </span>
          ))}
          {props.rewards
            .filter((r) => r.status === 'applied')
            .map((r) => (
              <span key={r.name} className="reward-chip">
                +{r.amount} {t(lang, r.name)}
              </span>
            ))}
        </div>
      )}
      <button ref={button} type="button" className="continue" onClick={props.onClose}>
        {t(lang, 'continue')}
      </button>
    </div>
  );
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

function TypedAnswer(props: { language: string; onAnswer: (answer: Answer) => void }) {
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => input.current?.focus(), []);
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
        autoComplete="off"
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
        if (next.length === total) queueMicrotask(() => onDone(next));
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
        picked.length > 0 && (
          <ol className="picked">
            {picked.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        )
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
