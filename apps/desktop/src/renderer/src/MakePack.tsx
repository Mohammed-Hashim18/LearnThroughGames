import { format, LOCALES } from '@game-learning/locales';
import {
  BookOpen,
  Bot,
  Camera,
  Check,
  Circle,
  ClipboardCopy,
  ExternalLink,
  FileUp,
  FolderOpen,
  KeyRound,
  LoaderCircle,
  Lock,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AnswerCheck,
  MakePackBridge,
  MakePackErrorCode,
  MakePackPhase,
  MakePackStatus,
  MakePackSummary,
  NotesLanguage,
  ReviewCheck,
} from '../../shared/make-pack-bridge.ts';
import { TranslatePack } from './TranslatePack.tsx';

declare global {
  interface Window {
    gameLearningMakePack: MakePackBridge;
  }
}

const api = window.gameLearningMakePack;
const TEXT = { ar: LOCALES.ar.makePack, en: LOCALES.en.makePack };
type Text = (typeof TEXT)['en'];

/** The steps the person sees. `plan` is part of reading; `check` finishes the last step. */
type Shown = keyof Text['steps'];
const SHOWN: Shown[] = ['read', 'facts', 'lessons', 'verify', 'questions', 'review'];
/** With the person's own AI the writing is done already: the app reads and checks it. */
const SHOWN_OWN: Shown[] = ['read', 'facts', 'lessons', 'questions'];
const shownOf = (phase: MakePackPhase, withAudio: boolean, own: boolean): Shown => {
  if (phase === 'plan') return 'read';
  if (phase === 'check') return withAudio ? 'audio' : own ? 'questions' : 'review';
  return phase;
};

type Mode = 'own-ai' | 'gemini';

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

function duration(t: Text, ms: number): string {
  const total = Math.round(ms / 1000);
  return format(t.duration, { m: Math.floor(total / 60), s: total % 60 });
}

type Stage =
  | { name: 'form' }
  | { name: 'running'; started: number }
  | { name: 'done'; summary: MakePackSummary; own: boolean }
  | { name: 'error'; code: MakePackErrorCode };

export function MakePackApp() {
  const [status, setStatus] = useState<MakePackStatus>();
  const [stage, setStage] = useState<Stage>({ name: 'form' });
  const [title, setTitle] = useState('');
  const [notesLang, setNotesLang] = useState<NotesLanguage>();
  const [age, setAge] = useState('');
  const [grade, setGrade] = useState('');
  const [notes, setNotes] = useState('');
  const [pdf, setPdf] = useState<{ name: string; pages: number }>();
  const [fileError, setFileError] = useState<MakePackErrorCode>();
  const [key, setKey] = useState('');
  const [changingKey, setChangingKey] = useState(false);
  const [voice, setVoice] = useState(false);
  const [mode, setMode] = useState<Mode>('own-ai');
  const [photos, setPhotos] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<MakePackErrorCode>();
  const [answer, setAnswer] = useState('');
  const [answerCheck, setAnswerCheck] = useState<AnswerCheck>();
  const [review, setReview] = useState('');
  const [reviewCheck, setReviewCheck] = useState<ReviewCheck>();
  const [reviewCopied, setReviewCopied] = useState(false);
  const [done, setDone] = useState<Set<Shown>>(new Set());
  const [active, setActive] = useState<Shown>();
  const [detail, setDetail] = useState('');
  const [now, setNow] = useState(Date.now());
  const withAudio = useRef(false);
  const ownRun = useRef(false);
  // "#translate": the same window shows "Translate a pack" (main window button, tray menu).
  const [view, setView] = useState(location.hash === '#translate' ? 'translate' : 'make');
  useEffect(() => {
    const onHash = () => setView(location.hash === '#translate' ? 'translate' : 'make');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    void api.status().then((s) => {
      setStatus(s);
      setNotesLang((l) => l ?? s.language);
    });
    return api.onProgress((p) => {
      const shown = shownOf(p.phase, withAudio.current, ownRun.current);
      if (p.type === 'log') {
        setDetail(p.message);
      } else if (p.state === 'active') {
        setActive(shown);
        setDetail('');
      } else if (p.phase !== 'read') {
        // "Reading" is done when the lessons are planned too.
        setDone((d) => new Set(d).add(shown));
      }
    });
  }, []);

  // A pasted answer is checked as soon as it changes (nothing is written).
  useEffect(() => {
    if (!answer.trim()) {
      setAnswerCheck(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      void api.checkAnswer(answer, notesLang ?? 'en').then((c) => {
        if (current) setAnswerCheck(c);
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [answer, notesLang]);

  // The second opinion is checked against the answer it reviews.
  useEffect(() => {
    if (!review.trim()) {
      setReviewCheck(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      void api.checkReview(review, answer, notesLang ?? 'en').then((c) => {
        if (current) setReviewCheck(c);
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [review, answer, notesLang]);

  useEffect(() => {
    if (stage.name !== 'running') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stage.name]);

  if (!status || !notesLang) return null;
  const lang = status.language;
  const t = TEXT[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  if (view === 'translate') {
    return (
      <main dir={dir} lang={lang} className="make-pack">
        <TranslatePack
          api={api}
          lang={lang}
          locked={status.locked}
          onBack={() => {
            location.hash = '';
          }}
        />
      </main>
    );
  }
  const own = mode === 'own-ai';
  const needKey = !own && !status.testMode && (status.key === 'none' || changingKey);
  const hasSource = pdf !== undefined || wordCount(notes) > 0;
  const answerReady = answerCheck?.ok === true && answerCheck.questions > 0;
  const canMake =
    !status.locked &&
    (own
      ? pdf === undefined &&
        (photos || wordCount(notes) > 0) &&
        answerReady &&
        (!review.trim() || reviewCheck?.ok === true)
      : hasSource && (!needKey || key.trim().length > 0));

  const form = () => {
    const gradeNumber = Number.parseInt(grade, 10);
    return {
      title,
      language: notesLang,
      ...(Number.isInteger(gradeNumber) ? { grade: gradeNumber } : {}),
      ...(age.trim() ? { ageRange: age.trim() } : {}),
      notes,
      usePdf: pdf !== undefined,
      voice: voice && status.voice[notesLang],
    };
  };

  const copyPrompt = async () => {
    setCopied(false);
    setCopyError(undefined);
    const result = await api.copyPrompt({
      ...form(),
      mode: 'own-ai',
      ...(photos ? { photos } : {}),
    });
    if (result.ok) setCopied(true);
    else setCopyError(result.code);
  };

  const chooseFile = async () => {
    setFileError(undefined);
    const file = await api.chooseFile();
    if (!file) return;
    if (file.kind === 'error') setFileError(file.code);
    else if (file.kind === 'pdf') setPdf({ name: file.name, pages: file.pages });
    else {
      setPdf(undefined);
      setNotes(file.text);
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const make = async () => {
    withAudio.current = voice && status.voice[notesLang];
    ownRun.current = own;
    setDone(new Set());
    setActive(undefined);
    setDetail('');
    setStage({ name: 'running', started: Date.now() });
    setNow(Date.now());
    const result = await api.start({
      ...form(),
      ...(needKey && key.trim() ? { key: key.trim() } : {}),
      ...(own
        ? {
            mode: 'own-ai' as const,
            answer,
            ...(review.trim() ? { review } : {}),
            ...(photos ? { photos } : {}),
          }
        : {}),
    });
    setKey('');
    setChangingKey(false);
    setStatus(await api.status());
    setStage(
      result.ok
        ? { name: 'done', summary: result.summary, own }
        : { name: 'error', code: result.code },
    );
  };

  return (
    <main dir={dir} lang={lang} className="make-pack">
      <h1>
        <Sparkles size="1em" aria-hidden className="icon" /> {t.title}
      </h1>

      {stage.name === 'form' && (
        <>
          <p className="note">{t.intro}</p>
          {status.testMode && <p className="note test">{t.testMode}</p>}
          {status.locked && (
            <p className="callout warn">
              <Lock size="1em" aria-hidden className="icon" /> {t.locked}
            </p>
          )}

          <fieldset className="mode">
            <legend className="label">{t.mode}</legend>
            {(['own-ai', 'gemini'] as const).map((m) => (
              <label key={m} className={`mode-choice${mode === m ? ' chosen' : ''}`}>
                <input
                  type="radio"
                  name="mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => setMode(m)}
                />
                <span>
                  <b>
                    {m === 'own-ai' ? (
                      <Bot size="1em" aria-hidden className="icon" />
                    ) : (
                      <KeyRound size="1em" aria-hidden className="icon" />
                    )}{' '}
                    {m === 'own-ai' ? t.modeOwn : t.modeGemini}
                  </b>
                  <small>{m === 'own-ai' ? t.modeOwnNote : t.modeGeminiNote}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="stack">
            <span className="label">{t.packTitle}</span>
            <input
              type="text"
              value={title}
              maxLength={80}
              placeholder={t.packTitlePlaceholder}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <div className="field">
            <span className="label">{t.language}</span>
            <span className="lang-switch">
              {(['ar', 'en'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  lang={l}
                  aria-pressed={notesLang === l}
                  className={notesLang === l ? 'primary' : ''}
                  onClick={() => setNotesLang(l)}
                >
                  {l === 'ar' ? 'العربية' : 'English'}
                </button>
              ))}
            </span>
          </div>

          <div className="field">
            <span className="label">{t.audience}</span>
            <span className="row">
              <label className="inline">
                {t.age}{' '}
                <input
                  type="text"
                  className="short"
                  value={age}
                  maxLength={20}
                  placeholder={t.agePlaceholder}
                  onChange={(e) => setAge(e.target.value)}
                />
              </label>
              <label className="inline">
                {t.grade}{' '}
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                />
              </label>
            </span>
          </div>

          <div className="stack">
            <span className="label notes-head">
              <span>{t.notes}</span>
              <span className="row">
                <button type="button" onClick={() => void chooseFile()}>
                  <FileUp size="1em" aria-hidden className="icon" /> {t.chooseFile}
                </button>
                <small>{t.fileTypes}</small>
              </span>
            </span>
            {pdf ? (
              <p className="chip">
                <BookOpen size="1em" aria-hidden className="icon" />{' '}
                <span dir="auto">{format(t.pdfChosen, { name: pdf.name, pages: pdf.pages })}</span>
                <button
                  type="button"
                  className="secondary"
                  aria-label={t.removeFile}
                  title={t.removeFile}
                  onClick={() => setPdf(undefined)}
                >
                  <X size="1em" aria-hidden className="icon" />
                </button>
              </p>
            ) : (
              <>
                <textarea
                  aria-label={t.notes}
                  dir={notesLang === 'ar' ? 'rtl' : 'ltr'}
                  lang={notesLang}
                  rows={11}
                  value={notes}
                  placeholder={t.notesPlaceholder}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <small className="count">{format(t.words, { count: wordCount(notes) })}</small>
              </>
            )}
            {fileError && <p className="callout warn">{t.errors[fileError]}</p>}
            {own && pdf && <p className="callout warn">{t.ownPdf}</p>}
          </div>

          {own && (
            <section className="own-ai">
              <label className="inline check">
                <input
                  type="checkbox"
                  checked={photos}
                  onChange={(e) => setPhotos(e.target.checked)}
                />{' '}
                <Camera size="1em" aria-hidden className="icon" /> {t.photos}
              </label>
              {photos && <p className="note">{t.photosNote}</p>}
              <span className="label">{t.ownStep1}</span>
              <span className="row">
                <button
                  type="button"
                  disabled={pdf !== undefined || (!photos && wordCount(notes) === 0)}
                  onClick={() => void copyPrompt()}
                >
                  <ClipboardCopy size="1em" aria-hidden className="icon" /> {t.copyPrompt}
                </button>
                {copied && (
                  <small className="ok" role="status">
                    <Check size="1em" aria-hidden className="icon" /> {t.copied}
                  </small>
                )}
              </span>
              {copyError && (
                <p className="callout warn">
                  {copyError === 'too-long' ? t.ownTooLong : t.errors[copyError]}
                </p>
              )}
              <label className="stack">
                <span className="label">{t.ownStep2}</span>
                <textarea
                  aria-label={t.ownStep2}
                  dir="ltr"
                  rows={7}
                  spellCheck={false}
                  value={answer}
                  placeholder={t.answerPlaceholder}
                  onChange={(e) => setAnswer(e.target.value)}
                />
              </label>
              {answerCheck?.ok === true && (
                <p className="callout ok-box" role="status">
                  <Check size="1em" aria-hidden className="icon ok" />{' '}
                  {format(t.answerFound, {
                    facts: answerCheck.facts,
                    lessons: answerCheck.lessons,
                    questions: answerCheck.questions,
                  })}
                  {answerCheck.leftOut.length > 0 && (
                    <> {format(t.answerLeftOut, { count: answerCheck.leftOut.length })}</>
                  )}
                  {photos && answerCheck.notesWords > 0 && (
                    <> {format(t.photosRead, { words: answerCheck.notesWords })}</>
                  )}
                </p>
              )}
              {answerCheck?.ok === false && answerCheck.problem !== 'empty' && (
                <p className="callout warn" role="alert">
                  {format(t.answerProblems[answerCheck.problem], { detail: answerCheck.detail })}
                </p>
              )}
              {answerReady && (
                <details className="second-opinion" open={review.length > 0}>
                  <summary className="label">{t.ownStep3}</summary>
                  <p className="note">{t.ownStep3Note}</p>
                  <span className="row">
                    <button
                      type="button"
                      onClick={() =>
                        void api
                          .copyReviewPrompt({ ...form(), mode: 'own-ai', answer })
                          .then(setReviewCopied)
                      }
                    >
                      <ClipboardCopy size="1em" aria-hidden className="icon" /> {t.copyReviewPrompt}
                    </button>
                    {reviewCopied && (
                      <small className="ok" role="status">
                        <Check size="1em" aria-hidden className="icon" /> {t.copied}
                      </small>
                    )}
                  </span>
                  <textarea
                    aria-label={t.reviewLabel}
                    dir="ltr"
                    rows={4}
                    spellCheck={false}
                    value={review}
                    placeholder={t.answerPlaceholder}
                    onChange={(e) => setReview(e.target.value)}
                  />
                  {reviewCheck?.ok === true && (
                    <p className="callout ok-box" role="status">
                      {reviewCheck.high + reviewCheck.low === 0
                        ? t.reviewClean
                        : format(t.reviewFound, { high: reviewCheck.high, low: reviewCheck.low })}
                    </p>
                  )}
                  {reviewCheck?.ok === false && reviewCheck.problem !== 'empty' && (
                    <p className="callout warn" role="alert">
                      {format(t.answerProblems[reviewCheck.problem], {
                        detail: reviewCheck.detail,
                      })}
                    </p>
                  )}
                </details>
              )}
            </section>
          )}

          {!own && !status.testMode && (
            <section className="key">
              <span className="label">
                <KeyRound size="1em" aria-hidden className="icon" /> {t.key}
              </span>
              {needKey ? (
                <>
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={t.key}
                    value={key}
                    placeholder={t.keyPlaceholder}
                    onChange={(e) => setKey(e.target.value)}
                  />
                  <small>
                    <button type="button" className="link" onClick={() => void api.getKeyPage()}>
                      {t.getKey} <ExternalLink size="0.9em" aria-hidden className="icon" />
                    </button>
                    {' · '}
                    {status.canSaveKey ? t.keyStored : t.keySession}
                  </small>
                </>
              ) : (
                <span className="row">
                  <ShieldCheck size="1em" aria-hidden className="icon ok" />
                  <span>
                    {status.key === 'env'
                      ? t.keyEnv
                      : status.key === 'session'
                        ? t.keySession
                        : t.keySaved}
                  </span>
                  <button type="button" onClick={() => setChangingKey(true)}>
                    {t.changeKey}
                  </button>
                  {status.key !== 'env' && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void api.clearKey().then(setStatus)}
                    >
                      {t.removeKey}
                    </button>
                  )}
                </span>
              )}
            </section>
          )}

          {status.voice[notesLang] && (
            <label className="inline check">
              <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} />{' '}
              {t.voice}
            </label>
          )}

          <section className="callout privacy">
            <b>{t.sentTitle}</b>
            <p>{own ? t.ownSent : t.sent}</p>
          </section>

          <footer>
            <button
              type="button"
              className="primary"
              disabled={!canMake}
              onClick={() => void make()}
            >
              <Sparkles size="1em" aria-hidden className="icon" /> {t.make}
            </button>
          </footer>
        </>
      )}

      {stage.name === 'running' && (
        <section aria-live="polite">
          <h2>{t.working}</h2>
          <p className="note">{t.workingNote}</p>
          <ol className="steps">
            {[
              ...(ownRun.current ? SHOWN_OWN : SHOWN),
              ...(withAudio.current ? (['audio'] as const) : []),
            ].map((step) => {
              const state = done.has(step) ? 'done' : active === step ? 'active' : 'waiting';
              return (
                <li
                  key={step}
                  className={state}
                  aria-current={state === 'active' ? 'step' : undefined}
                >
                  {state === 'done' ? (
                    <Check size="1.1em" aria-hidden className="icon" />
                  ) : state === 'active' ? (
                    <LoaderCircle size="1.1em" aria-hidden className="icon spin" />
                  ) : (
                    <Circle size="1.1em" aria-hidden className="icon" />
                  )}
                  <span>
                    {t.steps[step]}
                    {state === 'active' && detail && (
                      <small dir="auto" className="detail">
                        {detail}
                      </small>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="note">{format(t.elapsed, { time: duration(t, now - stage.started) })}</p>
          <footer>
            <button type="button" onClick={() => void api.cancel()}>
              <X size="1em" aria-hidden className="icon" /> {t.cancel}
            </button>
          </footer>
        </section>
      )}

      {stage.name === 'done' && (
        <Result
          t={t}
          own={stage.own}
          summary={stage.summary}
          locked={status.locked}
          onAgain={() => setStage({ name: 'form' })}
        />
      )}

      {stage.name === 'error' && (
        <section>
          <p className="callout warn" role="alert">
            <TriangleAlert size="1em" aria-hidden className="icon" /> {t.errors[stage.code]}
          </p>
          <footer>
            <button type="button" className="primary" onClick={() => setStage({ name: 'form' })}>
              {t.back}
            </button>
          </footer>
        </section>
      )}
    </main>
  );
}

function Result({
  t,
  own,
  summary,
  locked,
  onAgain,
}: {
  t: Text;
  own: boolean;
  summary: MakePackSummary;
  locked: boolean;
  onAgain: () => void;
}) {
  const issues =
    summary.lessonIssues.high +
    summary.lessonIssues.low +
    summary.questionIssues.high +
    summary.questionIssues.low;
  return (
    <section className="result">
      <h2>
        <Check size="1em" aria-hidden className="icon ok" /> {t.ready}
      </h2>
      <p className="pack-title" dir="auto">
        {summary.title}
      </p>
      <div className="stats">
        <div>
          <b>{summary.lessons}</b>
          {t.lessons}
        </div>
        <div>
          <b>{summary.facts}</b>
          {t.facts}
        </div>
        <div>
          <b>{summary.questions}</b>
          {t.questions}
        </div>
      </div>
      <ul className="types">
        {Object.entries(summary.types).map(([type, count]) => (
          <li key={type}>
            {t.types[type as keyof Text['types']]}: <b>{count}</b>
          </li>
        ))}
      </ul>
      <ul className="checks">
        <li>{format(t.taught, { taught: summary.factsTaught, total: summary.facts })}</li>
        <li>
          {issues === 0
            ? t.checksClean
            : format(t.checksFound, {
                lessons: summary.lessonIssues.high + summary.lessonIssues.low,
                questions: summary.questionIssues.high + summary.questionIssues.low,
              })}
        </li>
        {summary.removedQuestions > 0 && (
          <li>{format(own ? t.leftOut : t.removed, { count: summary.removedQuestions })}</li>
        )}
        {(summary.reviewRemoved ?? 0) > 0 && (
          <li>{format(t.reviewRemoved, { count: summary.reviewRemoved ?? 0 })}</li>
        )}
        {own && <li>{t.ownQuality}</li>}
        {summary.audio > 0 && <li>{format(t.audioMade, { count: summary.audio })}</li>}
        <li>{format(t.took, { time: duration(t, summary.ms) })}</li>
      </ul>
      <p className="note">{t.studyNote}</p>
      <footer>
        <button type="button" className="secondary" onClick={onAgain}>
          {t.another}
        </button>
        <button type="button" onClick={() => void api.openFolder(summary.dir)}>
          <FolderOpen size="1em" aria-hidden className="icon" /> {t.openFolder}
        </button>
        <button
          type="button"
          className="primary"
          disabled={locked}
          onClick={() => void api.study(summary.dir)}
        >
          <BookOpen size="1em" aria-hidden className="icon" /> {t.study}
        </button>
      </footer>
    </section>
  );
}
