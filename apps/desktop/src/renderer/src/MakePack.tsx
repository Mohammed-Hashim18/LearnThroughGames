import { format, LOCALES } from '@game-learning/locales';
import {
  BookOpen,
  Check,
  Circle,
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
  MakePackBridge,
  MakePackErrorCode,
  MakePackPhase,
  MakePackStatus,
  MakePackSummary,
  NotesLanguage,
} from '../../shared/make-pack-bridge.ts';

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
const shownOf = (phase: MakePackPhase, withAudio: boolean): Shown => {
  if (phase === 'plan') return 'read';
  if (phase === 'check') return withAudio ? 'audio' : 'review';
  return phase;
};

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

function duration(t: Text, ms: number): string {
  const total = Math.round(ms / 1000);
  return format(t.duration, { m: Math.floor(total / 60), s: total % 60 });
}

type Stage =
  | { name: 'form' }
  | { name: 'running'; started: number }
  | { name: 'done'; summary: MakePackSummary }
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
  const [done, setDone] = useState<Set<Shown>>(new Set());
  const [active, setActive] = useState<Shown>();
  const [detail, setDetail] = useState('');
  const [now, setNow] = useState(Date.now());
  const withAudio = useRef(false);

  useEffect(() => {
    void api.status().then((s) => {
      setStatus(s);
      setNotesLang((l) => l ?? s.language);
    });
    return api.onProgress((p) => {
      const shown = shownOf(p.phase, withAudio.current);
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

  useEffect(() => {
    if (stage.name !== 'running') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stage.name]);

  if (!status || !notesLang) return null;
  const lang = status.language;
  const t = TEXT[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const needKey = !status.testMode && (status.key === 'none' || changingKey);
  const hasSource = pdf !== undefined || wordCount(notes) > 0;
  const canMake = !status.locked && hasSource && (!needKey || key.trim().length > 0);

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
    setDone(new Set());
    setActive(undefined);
    setDetail('');
    setStage({ name: 'running', started: Date.now() });
    setNow(Date.now());
    const gradeNumber = Number.parseInt(grade, 10);
    const result = await api.start({
      title,
      language: notesLang,
      ...(Number.isInteger(gradeNumber) ? { grade: gradeNumber } : {}),
      ...(age.trim() ? { ageRange: age.trim() } : {}),
      notes,
      usePdf: pdf !== undefined,
      ...(needKey && key.trim() ? { key: key.trim() } : {}),
      voice: withAudio.current,
    });
    setKey('');
    setChangingKey(false);
    setStatus(await api.status());
    setStage(
      result.ok ? { name: 'done', summary: result.summary } : { name: 'error', code: result.code },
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
          </div>

          {!status.testMode && (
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
            <p>{t.sent}</p>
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
            {[...SHOWN, ...(withAudio.current ? (['audio'] as const) : [])].map((step) => {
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
  summary,
  locked,
  onAgain,
}: {
  t: Text;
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
          <li>{format(t.removed, { count: summary.removedQuestions })}</li>
        )}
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
