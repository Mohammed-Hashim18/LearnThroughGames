import {
  decisionFor,
  type EditProblem,
  type PackReview,
  type Question,
  type QuestionFlag,
  questionFingerprint,
  questionsByLesson,
  reviewBadge,
  reviewProgress,
} from '@game-learning/content';
import { format, isRtl, LOCALES } from '@game-learning/locales';
import {
  BadgeCheck,
  Check,
  Flag,
  FolderDown,
  Keyboard,
  Lock,
  Pencil,
  RefreshCw,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ExportResult,
  ReviewBridge,
  ReviewData,
  ReviewDecision,
  ReviewStatus,
} from '../../shared/review-bridge.ts';

declare global {
  interface Window {
    gameLearningReview: ReviewBridge;
  }
}

const api = window.gameLearningReview;
const TEXT = { ar: LOCALES.ar.review, en: LOCALES.en.review };
type Text = (typeof TEXT)['en'];

type Filter = 'all' | 'todo' | 'flagged' | 'removed';
type Status = 'keep' | 'edited' | 'removed' | 'todo';

export function ReviewApp() {
  const [status, setStatus] = useState<ReviewStatus>();
  useEffect(() => {
    void api.status().then(setStatus);
  }, []);
  if (!status) return null;
  if (status.locked) return <Locked language={status.language} onStatus={setStatus} />;
  return <ReviewPage data={status.data} />;
}

/** A parent PIN is set: ask for it first. */
function Locked({
  language,
  onStatus,
}: {
  language: 'ar' | 'en';
  onStatus: (s: ReviewStatus) => void;
}) {
  const t = TEXT[language];
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  const [wait, setWait] = useState(0);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = await api.unlock(pin);
    setWrong(next.locked);
    setWait(next.locked ? (next.waitSeconds ?? 0) : 0);
    if (!next.locked) onStatus(next);
  };
  return (
    <main dir={language === 'ar' ? 'rtl' : 'ltr'} lang={language} className="review">
      <h1>{t.title}</h1>
      <form className="pin" onSubmit={submit}>
        <p>
          <Lock size="1em" aria-hidden className="icon" /> {t.locked}
        </p>
        <label>
          {t.pin}{' '}
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            // biome-ignore lint/a11y/noAutofocus: the PIN is the only thing on the page
            autoFocus
          />
        </label>{' '}
        <button type="submit" className="primary">
          {t.unlock}
        </button>
        {wrong && (
          <p role="alert" className="problem">
            {wait > 0 ? t.pinWait.replace('{seconds}', String(wait)) : t.wrongPin}
          </p>
        )}
      </form>
    </main>
  );
}

function ReviewPage({ data }: { data: ReviewData }) {
  const lang = data.language;
  const t = TEXT[lang];
  const packLang = data.manifest.language;
  const packDir = isRtl(packLang) ? 'rtl' : 'ltr';
  const [review, setReview] = useState<PackReview>(data.review);
  const [filter, setFilter] = useState<Filter>('all');
  const [activeId, setActiveId] = useState<string | undefined>(data.questions[0]?.id);
  const [editing, setEditing] = useState<string>();
  const [reviewer, setReviewer] = useState(data.review.reviewer);
  const [exported, setExported] = useState<ExportResult>();
  const cards = useRef(new Map<string, HTMLElement>());

  const checked = useMemo(
    () => new Set(data.manifest.review?.fingerprints ?? []),
    [data.manifest.review],
  );
  const statusOf = useCallback(
    (q: Question): Status => {
      const entry = decisionFor(review, q);
      if (entry) return entry.decision;
      return checked.has(questionFingerprint(q)) ? 'keep' : 'todo';
    },
    [review, checked],
  );
  const facts = useMemo(() => new Map(data.facts.map((f) => [f.id, f.statement])), [data.facts]);
  const groups = useMemo(
    () => questionsByLesson(data.questions, data.facts, data.manifest),
    [data.questions, data.facts, data.manifest],
  );
  const shows = (q: Question) =>
    filter === 'all' ||
    (filter === 'todo' && statusOf(q) === 'todo') ||
    (filter === 'flagged' && (data.flags[q.id]?.length ?? 0) > 0) ||
    (filter === 'removed' && statusOf(q) === 'removed');
  const visible = groups.flatMap((g) => g.questions).filter(shows);
  const progress = reviewProgress(data.questions, review, data.manifest);
  const badge = reviewBadge(data.questions, review, data.manifest);
  const counts: Record<Filter, number> = {
    all: data.questions.length,
    todo: progress.notReviewed,
    flagged: data.questions.filter((q) => (data.flags[q.id]?.length ?? 0) > 0).length,
    removed: progress.removed,
  };
  const number = new Map(data.questions.map((q, i) => [q.id, i + 1]));

  // The active question is always in view and has the keyboard focus.
  useEffect(() => {
    if (!activeId || editing) return;
    const el = cards.current.get(activeId);
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeId, editing]);

  const move = useCallback(
    (step: number) => {
      if (visible.length === 0) return;
      const at = visible.findIndex((q) => q.id === activeId);
      const next = visible[Math.min(visible.length - 1, Math.max(0, at + step))];
      if (next) setActiveId(next.id);
    },
    [visible, activeId],
  );

  const decide = useCallback(
    async (id: string, decision: ReviewDecision, edited?: unknown) => {
      // Go on to the next question at once, so a teacher can press K K K quickly (an undo or
      // an edit stays on the same question). The main process saves decisions in order.
      if (decision === 'keep' || decision === 'remove') {
        const next = visible[visible.findIndex((q) => q.id === id) + 1];
        if (next) setActiveId(next.id);
      }
      const result = await api.decide(id, decision, edited);
      if (!result.ok) return result.problems;
      setReview(result.review);
      setEditing(undefined);
      setExported(undefined);
      return undefined;
    },
    [visible],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        e.preventDefault();
        move(e.code === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (!activeId || !visible.some((q) => q.id === activeId)) return;
      const action: Record<string, ReviewDecision> = {
        KeyK: 'keep',
        KeyR: 'remove',
        KeyU: 'clear',
      };
      if (e.code === 'KeyE') {
        e.preventDefault();
        setEditing(activeId);
      } else if (action[e.code]) {
        e.preventDefault();
        void decide(activeId, action[e.code] as ReviewDecision);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, activeId, visible, move, decide]);

  const saveReviewer = async () => {
    if (reviewer.trim() === review.reviewer) return;
    setReview(await api.setReviewer(reviewer));
  };

  const percent = progress.total ? Math.round((100 * progress.reviewed) / progress.total) : 0;

  return (
    <main dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="review">
      <h1>{t.title}</h1>
      <p className="pack-title" dir="auto" lang={packLang}>
        {data.manifest.title}
      </p>
      <p className="note">{t.intro}</p>
      {badge.state === 'checked' && (
        <p className="badge checked">
          <BadgeCheck size="1.1em" aria-hidden className="icon" />{' '}
          {LOCALES[lang].review.badge.checked}
          {badge.reviewer && <bdi> · {format(t.badge.by, { name: badge.reviewer })}</bdi>}
          <bdi> · {badge.date.slice(0, 10)}</bdi>
        </p>
      )}
      {badge.state === 'outdated' && (
        <p className="badge outdated">
          <TriangleAlert size="1em" aria-hidden className="icon" />{' '}
          {format(t.badge.outdated, { count: badge.notReviewed })}
        </p>
      )}

      <div className="field">
        <label htmlFor="reviewer" className="label">
          {t.reviewer}
        </label>
        <input
          id="reviewer"
          type="text"
          dir="auto"
          maxLength={80}
          placeholder={t.reviewerHint}
          value={reviewer}
          onChange={(e) => setReviewer(e.target.value)}
          onBlur={() => void saveReviewer()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
      </div>

      <div className="progress">
        <div
          className="bar"
          role="progressbar"
          aria-label={t.title}
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.reviewed}
          aria-valuetext={format(t.progress, { done: progress.reviewed, total: progress.total })}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
        <span className="count" aria-live="polite">
          {format(t.progress, { done: progress.reviewed, total: progress.total })}
        </span>
      </div>

      <div className="filters" role="radiogroup" aria-label={t.filters}>
        {(['all', 'todo', 'flagged', 'removed'] as const).map((f) => (
          // biome-ignore lint/a11y/useSemanticElements: a row of toggle buttons reads better than radio inputs here
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={filter === f}
            className={filter === f ? 'primary' : ''}
            onClick={() => setFilter(f)}
          >
            {t[`filter${f[0]?.toUpperCase()}${f.slice(1)}` as 'filterAll']}{' '}
            <small>{counts[f]}</small>
          </button>
        ))}
      </div>
      <p className="note keys">
        <Keyboard size="1em" aria-hidden className="icon" /> {t.shortcuts}
      </p>

      {visible.length === 0 && <p className="empty">{filter === 'todo' ? t.allDone : t.empty}</p>}

      {groups.map((group) => {
        const shown = group.questions.filter(shows);
        if (shown.length === 0) return null;
        return (
          <section key={group.lessonId} aria-labelledby={`lesson-${group.lessonId}`}>
            <h2 id={`lesson-${group.lessonId}`} dir="auto" lang={packLang}>
              {group.title}
            </h2>
            {shown.map((q) => {
              const entry = decisionFor(review, q);
              const current = entry?.decision === 'edited' && entry.question ? entry.question : q;
              const st = statusOf(q);
              return (
                <article
                  key={q.id}
                  ref={(el) => {
                    if (el) cards.current.set(q.id, el);
                    else cards.current.delete(q.id);
                  }}
                  tabIndex={-1}
                  aria-labelledby={`q-${q.id}`}
                  className={`question ${st} ${activeId === q.id ? 'active' : ''}`}
                  data-question={q.id}
                  onFocus={() => setActiveId(q.id)}
                >
                  <header>
                    <span className="num">{number.get(q.id)}</span>
                    <span className={`status ${st}`}>{t.status[st]}</span>
                    {(data.flags[q.id] ?? []).map((flag) => (
                      <FlagChip key={`${flag.source}-${flag.kind}`} flag={flag} t={t} />
                    ))}
                  </header>
                  {editing === q.id ? (
                    <EditForm
                      question={current}
                      t={t}
                      packLang={packLang}
                      packDir={packDir}
                      onCancel={() => setEditing(undefined)}
                      onSave={(edited) => decide(q.id, 'edit', edited)}
                    />
                  ) : (
                    <>
                      <p className="prompt" id={`q-${q.id}`} dir="auto" lang={packLang}>
                        {current.prompt}
                      </p>
                      <Answer question={current} t={t} packLang={packLang} />
                      <dl>
                        <dt>{t.explanation}</dt>
                        <dd dir="auto" lang={packLang}>
                          {current.explanation}
                        </dd>
                        <dt>{t.fact}</dt>
                        {current.factIds.map((id) => (
                          <dd key={id} dir="auto" lang={packLang} className="fact">
                            {facts.get(id) ?? id}
                          </dd>
                        ))}
                      </dl>
                      <div className="actions">
                        <button
                          type="button"
                          aria-pressed={st === 'keep'}
                          className={st === 'keep' ? 'chosen keep' : ''}
                          onClick={() => void decide(q.id, 'keep')}
                        >
                          <Check size="1em" aria-hidden className="icon" /> {t.keep} <kbd>K</kbd>
                        </button>
                        <button
                          type="button"
                          aria-pressed={st === 'edited'}
                          className={st === 'edited' ? 'chosen edited' : ''}
                          onClick={() => setEditing(q.id)}
                        >
                          <Pencil size="1em" aria-hidden className="icon" /> {t.edit} <kbd>E</kbd>
                        </button>
                        <button
                          type="button"
                          aria-pressed={st === 'removed'}
                          className={st === 'removed' ? 'chosen removed' : ''}
                          onClick={() => void decide(q.id, 'remove')}
                        >
                          <Trash2 size="1em" aria-hidden className="icon" /> {t.remove} <kbd>R</kbd>
                        </button>
                        {entry && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void decide(q.id, 'clear')}
                          >
                            <Undo2 size="1em" aria-hidden className="icon" /> {t.undo} <kbd>U</kbd>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </section>
        );
      })}

      <footer>
        <span className="saved">
          {exported?.ok ? (
            format(t.exported, { count: exported.questions, dir: exported.dir })
          ) : exported ? (
            format(t.exportFailed, { error: exported.error })
          ) : (
            <>
              {t.savedIn.split('{file}')[0]}
              <bdi dir="ltr">{data.reviewFile}</bdi>
            </>
          )}
        </span>
        <button
          type="button"
          onClick={() => void api.exportCopy().then((r) => r && setExported(r))}
        >
          <FolderDown size="1em" aria-hidden className="icon" /> {t.export}
        </button>
        <button
          type="button"
          className="primary"
          title={t.applyNote}
          onClick={() => void api.apply()}
        >
          <RefreshCw size="1em" aria-hidden className="icon" /> {t.apply}
        </button>
      </footer>
    </main>
  );
}

function FlagChip({ flag, t }: { flag: QuestionFlag; t: Text }) {
  const label = t.flags[flag.kind];
  return (
    <span className={`flag ${flag.severity}`} title={flag.problem ?? label}>
      <Flag size="0.9em" aria-hidden className="icon" />{' '}
      <span>
        {flag.source === 'pipeline' ? t.flags.pipeline : t.flags.check}: {label}
        {flag.severity === 'high' ? ` (${t.flags.serious})` : ''}
      </span>
      {flag.problem && (
        <span className="why" dir="auto">
          {' '}
          — {flag.problem}
        </span>
      )}
    </span>
  );
}

/** The answer, the wrong choices, or the items, depending on the kind of question. */
function Answer({ question: q, t, packLang }: { question: Question; t: Text; packLang: string }) {
  const tf = LOCALES[isRtl(packLang) ? 'ar' : 'en'].review;
  switch (q.type) {
    case 'multiple-choice':
      return (
        <dl>
          <dt>{t.rightAnswer}</dt>
          <dd className="right" dir="auto" lang={packLang}>
            {q.choices[q.answerIndex] ?? '—'}
          </dd>
          <dt>{t.wrongChoices}</dt>
          {q.choices
            .filter((_, i) => i !== q.answerIndex)
            .map((c) => (
              <dd key={c} className="wrong" dir="auto" lang={packLang}>
                {c}
              </dd>
            ))}
        </dl>
      );
    case 'true-false':
      return (
        <dl>
          <dt>{t.rightAnswer}</dt>
          <dd className="right" lang={packLang}>
            {q.answer ? tf.true : tf.false}
          </dd>
        </dl>
      );
    case 'typed':
      return (
        <dl>
          <dt>{t.acceptedAnswers}</dt>
          {q.answers.map((a) => (
            <dd key={a} className="right" dir="auto" lang={packLang}>
              {a}
            </dd>
          ))}
        </dl>
      );
    case 'ordering':
      return (
        <dl>
          <dt>{t.rightOrder}</dt>
          <dd>
            <ol dir="auto" lang={packLang}>
              {q.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          </dd>
        </dl>
      );
    case 'matching':
      return (
        <dl>
          <dt>{t.pairs}</dt>
          {q.pairs.map((p) => (
            <dd key={p.left} dir="auto" lang={packLang}>
              {p.left} ↔ {p.right}
            </dd>
          ))}
        </dl>
      );
  }
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** Inline edit: the question, the choices and which is right, and the explanation. */
function EditForm({
  question,
  t,
  packLang,
  packDir,
  onCancel,
  onSave,
}: {
  question: Question;
  t: Text;
  packLang: string;
  packDir: 'rtl' | 'ltr';
  onCancel: () => void;
  onSave: (edited: Question) => Promise<EditProblem[] | undefined>;
}) {
  const [draft, setDraft] = useState<Question>(question);
  const [list, setList] = useState(() =>
    draft.type === 'typed'
      ? draft.answers.join('\n')
      : draft.type === 'ordering'
        ? draft.items.join('\n')
        : '',
  );
  const [problems, setProblems] = useState<EditProblem[]>();
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => first.current?.focus(), []);
  const id = question.id;

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    const edited =
      draft.type === 'typed'
        ? { ...draft, answers: lines(list) }
        : draft.type === 'ordering'
          ? { ...draft, items: lines(list) }
          : draft;
    setProblems(await onSave(edited));
  };
  const set = (patch: Partial<Question>) => setDraft({ ...draft, ...patch } as Question);

  return (
    <form
      className="edit"
      onSubmit={save}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        } else if (e.key === 'Enter' && e.ctrlKey) void save(e);
      }}
    >
      <label>
        {t.question}
        <textarea
          ref={first}
          rows={2}
          dir={packDir}
          lang={packLang}
          value={draft.prompt}
          onChange={(e) => set({ prompt: e.target.value })}
        />
      </label>
      {draft.type === 'multiple-choice' && (
        <fieldset>
          <legend>{t.choicesEdit}</legend>
          {draft.choices.map((choice, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: choices are edited in place by position
            <div className="choice-row" key={i}>
              <input
                type="radio"
                name={`right-${id}`}
                checked={draft.answerIndex === i}
                aria-label={format(t.isRight, { n: i + 1 })}
                onChange={() => set({ answerIndex: i })}
              />
              <input
                type="text"
                dir={packDir}
                lang={packLang}
                aria-label={format(t.choice, { n: i + 1 })}
                value={choice}
                onChange={(e) =>
                  set({ choices: draft.choices.map((c, j) => (j === i ? e.target.value : c)) })
                }
              />
            </div>
          ))}
        </fieldset>
      )}
      {draft.type === 'true-false' && (
        <fieldset>
          <legend>{t.rightAnswer}</legend>
          {[true, false].map((value) => (
            <label key={String(value)} className="inline">
              <input
                type="radio"
                name={`tf-${id}`}
                checked={draft.answer === value}
                onChange={() => set({ answer: value })}
              />{' '}
              {value ? t.true : t.false}
            </label>
          ))}
        </fieldset>
      )}
      {(draft.type === 'typed' || draft.type === 'ordering') && (
        <label>
          {draft.type === 'typed' ? t.acceptedAnswers : t.rightOrder}{' '}
          <small>({t.onePerLine})</small>
          <textarea
            rows={Math.max(3, lines(list).length + 1)}
            dir={packDir}
            lang={packLang}
            value={list}
            onChange={(e) => setList(e.target.value)}
          />
        </label>
      )}
      {draft.type === 'matching' && (
        <fieldset>
          <legend>{t.pairs}</legend>
          {draft.pairs.map((pair, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: pairs are edited in place by position
            <div className="choice-row" key={i}>
              <input
                type="text"
                dir={packDir}
                lang={packLang}
                aria-label={format(t.left, { n: i + 1 })}
                value={pair.left}
                onChange={(e) =>
                  set({
                    pairs: draft.pairs.map((p, j) =>
                      j === i ? { ...p, left: e.target.value } : p,
                    ),
                  })
                }
              />
              <span aria-hidden>↔</span>
              <input
                type="text"
                dir={packDir}
                lang={packLang}
                aria-label={format(t.right, { n: i + 1 })}
                value={pair.right}
                onChange={(e) =>
                  set({
                    pairs: draft.pairs.map((p, j) =>
                      j === i ? { ...p, right: e.target.value } : p,
                    ),
                  })
                }
              />
            </div>
          ))}
        </fieldset>
      )}
      <label>
        {t.explanation}
        <textarea
          rows={2}
          dir={packDir}
          lang={packLang}
          value={draft.explanation}
          onChange={(e) => set({ explanation: e.target.value })}
        />
      </label>
      {problems && problems.length > 0 && (
        <ul role="alert" className="problem">
          {problems.map((p) => (
            <li key={p}>{t.problems[p]}</li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button type="submit" className="primary">
          <Check size="1em" aria-hidden className="icon" /> {t.save} <kbd>Ctrl+Enter</kbd>
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          {t.cancel} <kbd>Esc</kbd>
        </button>
      </div>
    </form>
  );
}
