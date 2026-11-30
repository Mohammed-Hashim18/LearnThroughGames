import { format, LOCALES } from '@game-learning/locales';
import type { Answer, ChallengeView } from '@game-learning/protocol';
import { CalendarCheck, Flame, Repeat, Shield } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DailyMessage, HomeBridge, HomeStatus } from '../../shared/home-bridge.ts';

type Lang = 'ar' | 'en';
type Daily = NonNullable<HomeStatus['daily']>;
type Question = Extract<DailyMessage, { type: 'daily.question' }>;
type Feedback = Extract<DailyMessage, { type: 'daily.feedback' }>;

const TEXT = { ar: LOCALES.ar.daily, en: LOCALES.en.daily };

/**
 * The question of the day in the main window, then the quick review that keeps the streak
 * (the streak shield). Rewards are XP only: no game needs to be running.
 */
export function DailyCard(props: { api: HomeBridge; daily: Daily; lang: Lang }) {
  const { api, daily, lang } = props;
  const t = TEXT[lang];
  const [question, setQuestion] = useState<Question>();
  const [feedback, setFeedback] = useState<Feedback>();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(
    () =>
      api.onDaily((message) => {
        if (message.type === 'daily.question') {
          setFeedback(undefined);
          setQuestion(message);
        } else setFeedback(message);
      }),
    [api],
  );
  // Keyboard and screen reader users land on the new question or result.
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus when the step changes
  useEffect(() => {
    if (question || feedback) heading.current?.focus();
  }, [question?.id, feedback?.id]);

  const left = Math.max(0, (feedback?.needed ?? daily.needed) - (feedback?.done ?? daily.done));
  const progressText =
    left > 0
      ? format(daily.shields ? t.more : t.moreNoShield, { left })
      : daily.shields
        ? t.done
        : t.doneNoShield;
  const close = () => {
    setQuestion(undefined);
    setFeedback(undefined);
  };

  let body: React.ReactNode;
  if (question && feedback) {
    body = (
      <>
        <p className={`verdict ${feedback.correct ? 'good' : 'bad'}`}>
          {feedback.correct ? `✅ ${t.right}` : `💡 ${t.wrong}`}
        </p>
        {!feedback.correct && (
          <p>
            {t.answer}: <bdi dir="auto">{answerText(feedback.correctAnswer, question.view, t)}</bdi>
          </p>
        )}
        {feedback.explanation && <p dir="auto">{feedback.explanation}</p>}
        {feedback.rewards.map((r) => (
          <p key={r.name} className="reward">
            +{r.amount} {t.xp} · {t.praise}
          </p>
        ))}
        <Dots done={feedback.done} needed={feedback.needed} />
        <p>
          {daily.shields && <Shield size="1em" aria-hidden className="icon" />} {progressText}
        </p>
        <div className="row">
          {left > 0 && (
            <button type="button" className="primary" onClick={() => void api.dailyAsk()}>
              {t.next}
            </button>
          )}
          <button type="button" onClick={close}>
            {left > 0 ? t.later : t.close}
          </button>
        </div>
      </>
    );
  } else if (question) {
    body = (
      <QuestionView
        key={question.id}
        question={question}
        t={t}
        onAnswer={(answer) => void api.dailyAnswer(question.id, answer)}
        onLater={close}
      />
    );
  } else if (!daily.answered) {
    body = (
      <>
        <p>{t.intro}</p>
        {daily.xp > 0 && <p className="reward">{format(t.reward, { xp: daily.xp })}</p>}
        <button type="button" className="primary" onClick={() => void api.dailyAsk()}>
          {t.start}
        </button>
      </>
    );
  } else {
    body = (
      <>
        <Dots done={daily.done} needed={daily.needed} />
        <p>
          {daily.shields && <Shield size="1em" aria-hidden className="icon" />} {progressText}
        </p>
        {left > 0 ? (
          <button type="button" className="primary" onClick={() => void api.dailyAsk()}>
            <Repeat size="1em" aria-hidden className="icon" /> {t.review}
          </button>
        ) : (
          <p className="note">{t.doneToday}</p>
        )}
      </>
    );
  }

  const step = question
    ? question.step === 0
      ? t.title
      : `${t.review} · ${format(t.step, { step: question.step + 1, steps: question.steps })}`
    : t.title;
  return (
    <section className="daily" aria-labelledby="daily-title" aria-live="polite">
      <div className="daily-head">
        <h2 id="daily-title" ref={heading} tabIndex={-1}>
          <CalendarCheck size="1em" aria-hidden className="icon" /> {step}
        </h2>
        {daily.dayStreak > 0 && (
          <span className="day-streak">
            <Flame size="1em" aria-hidden className="icon" /> {daily.dayStreak} {t.streak}
          </span>
        )}
      </div>
      {body}
    </section>
  );
}

function Dots(props: { done: number; needed: number }) {
  return (
    <div className="dots" role="img" aria-label={`${props.done}/${props.needed}`}>
      {Array.from({ length: props.needed }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed positions
        <span key={i} className={i < props.done ? 'dot on' : 'dot'} />
      ))}
    </div>
  );
}

type Text = (typeof TEXT)['en'];

function QuestionView(props: {
  question: Question;
  t: Text;
  onAnswer: (answer: Answer) => void;
  onLater: () => void;
}) {
  const { question, t, onAnswer } = props;
  const view = question.view;
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const answer = (a: Answer) => {
    if (sent) return;
    setSent(true);
    onAnswer(a);
  };

  let choices: React.ReactNode = null;
  if (view.kind === 'multiple-choice') {
    choices = view.choices.map((c, i) => (
      <Choice key={c} n={i + 1} label={c} onClick={() => answer({ kind: 'choice', index: i })} />
    ));
  } else if (view.kind === 'true-false') {
    choices = (
      <>
        <Choice n={1} label={t.yes} onClick={() => answer({ kind: 'boolean', value: true })} />
        <Choice n={2} label={t.no} onClick={() => answer({ kind: 'boolean', value: false })} />
      </>
    );
  } else if (view.kind === 'typed') {
    choices = (
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) answer({ kind: 'text', value: typed.trim() });
        }}
      >
        <input
          className="typed-input"
          dir="auto"
          maxLength={200}
          aria-label={t.type}
          placeholder={t.type}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="primary">
          {t.send}
        </button>
      </form>
    );
  } else {
    const items = view.kind === 'ordering' ? view.items : view.right;
    const total = view.kind === 'ordering' ? items.length : view.left.length;
    const pick = (item: string) => {
      const next = [...picked, item];
      setPicked(next);
      if (next.length === total) {
        answer(
          view.kind === 'ordering'
            ? { kind: 'order', items: next }
            : { kind: 'pairs', right: next },
        );
      }
    };
    choices = (
      <>
        {view.kind === 'matching' ? (
          <ul className="pairs">
            {view.left.map((l, i) => (
              <li key={l} className={i === picked.length ? 'current' : ''} dir="auto">
                {l} — {picked[i] ?? (i === picked.length ? '?' : '')}
              </li>
            ))}
          </ul>
        ) : (
          picked.length > 0 && (
            <p className="picked" dir="auto">
              {picked.map((p, i) => `${i + 1}. ${p}`).join('   ')}
            </p>
          )
        )}
        <p className="note">{view.kind === 'ordering' ? t.order : t.match}</p>
        {items
          .filter((item) => !picked.includes(item))
          .map((item, i) => (
            <Choice key={item} n={i + 1} label={item} onClick={() => pick(item)} />
          ))}
        {picked.length > 0 && (
          <button type="button" onClick={() => setPicked(picked.slice(0, -1))}>
            {t.undo}
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <p className="prompt" dir="auto">
        {view.prompt}
      </p>
      <div className="choices">{choices}</div>
      <div className="row">
        <button type="button" className="later" onClick={props.onLater}>
          {t.later}
        </button>
      </div>
    </>
  );
}

function Choice(props: { n: number; label: string; onClick: () => void }) {
  return (
    <button type="button" className="choice" onClick={props.onClick}>
      <span className="num" aria-hidden>
        {props.n}
      </span>
      <bdi dir="auto">{props.label}</bdi>
    </button>
  );
}

function answerText(a: Answer, view: ChallengeView, t: Text): string {
  if (a.kind === 'choice' && view.kind === 'multiple-choice') return view.choices[a.index] ?? '';
  if (a.kind === 'boolean') return a.value ? t.yes : t.no;
  if (a.kind === 'text') return a.value;
  if (a.kind === 'order') return a.items.map((item, i) => `${i + 1}. ${item}`).join('  ');
  if (a.kind === 'pairs' && view.kind === 'matching') {
    return view.left.map((l, i) => `${l}: ${a.right[i] ?? ''}`).join(' · ');
  }
  return '';
}
