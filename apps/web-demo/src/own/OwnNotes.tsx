import type { Lang } from '@game-learning/locales';
import { OWN_AI_MAX_WORDS, ownAiPrompt, readOwnAiAnswer } from '@game-learning/pipeline/own-ai';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Circle,
  CircleCheck,
  ClipboardCopy,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  Lock,
  Play,
  WandSparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RawPack } from '../packs.ts';
import { demoText, isRtl } from '../text.ts';
import { packFromOwnAnswer } from './from-answer.ts';
import { type ErrorCode, OwnPackError } from './gemini.ts';
import {
  type GenerateResult,
  generateOwnPack,
  MAX_NOTES,
  type Progress,
  STEPS,
  type StepId,
} from './generate.ts';
import type { NotesLanguage } from './prompts.ts';
import { SAMPLE_NOTES } from './samples.ts';
import { loadApiKey, saveApiKey, savePack } from './saved.ts';

export const KEY_URL = 'https://aistudio.google.com/apikey';

/** "Your own AI" takes long notes (the prompt allows about 3000 words); a Gemini key, MAX_NOTES. */
export const OWN_AI_MAX_CHARS = OWN_AI_MAX_WORDS * 8;

/** Copies text: the clipboard API, or (blocked, e.g. an embedded page) the older copy command. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

type StepState = { state: 'waiting' | 'active' | 'done'; count?: number };
type Steps = Record<StepId, StepState>;
const waiting = (): Steps =>
  Object.fromEntries(STEPS.map((s) => [s, { state: 'waiting' }])) as Steps;

const fill = (text: string, values: Record<string, number | string>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));

/**
 * "Use my own notes": the visitor's notes, language and own Gemini key; then the AI's steps,
 * shown as they happen; then a summary and Play.
 */
export function OwnNotesPanel(props: {
  lang: Lang;
  onBack: () => void;
  onPlay: (pack: RawPack) => void;
}) {
  const text = demoText(props.lang).own;
  const [notes, setNotes] = useState('');
  // The notes were longer than the box takes (shown once, until the notes change).
  const [cut, setCut] = useState(false);
  const [notesLang, setNotesLang] = useState<NotesLanguage>(props.lang);
  const [apiKey, setApiKey] = useState(loadApiKey);
  const [phase, setPhase] = useState<'form' | 'working' | 'ready'>('form');
  const [steps, setSteps] = useState<Steps>(waiting);
  const [error, setError] = useState<ErrorCode | undefined>();
  const [result, setResult] = useState<GenerateResult | undefined>();
  const abort = useRef<AbortController | undefined>(undefined);
  // "Your own AI" (the default): no key, the visitor's own AI chat writes the pack.
  const [mode, setMode] = useState<'own-ai' | 'key'>('own-ai');
  const [copied, setCopied] = useState<'yes' | 'failed' | undefined>();
  const [answer, setAnswer] = useState('');
  const read = useMemo(
    () => (answer.trim() ? readOwnAiAnswer(answer, notesLang) : undefined),
    [answer, notesLang],
  );
  const enoughNotes = notes.trim().split(/\s+/).filter(Boolean).length >= 8;
  const prompt = ownAiPrompt({ notes, language: notesLang });
  const notesLimit = mode === 'key' ? MAX_NOTES : OWN_AI_MAX_CHARS;
  // The AI's answer pasted into the notes box by mistake: offer to use it as the answer.
  const notesAreAnswer = useMemo(
    () => mode === 'own-ai' && notes.includes('{') && readOwnAiAnswer(notes, notesLang).ok,
    [mode, notes, notesLang],
  );
  const [tried, setTried] = useState(false);

  const changeNotes = (value: string) => {
    setCut(value.length > OWN_AI_MAX_CHARS);
    setNotes(value.slice(0, OWN_AI_MAX_CHARS));
    setCopied(undefined);
    setTried(false);
  };

  const copyPrompt = async () => {
    setTried(true);
    if (!enoughNotes) return;
    setCopied((await copyText(prompt)) ? 'yes' : 'failed');
  };

  const moveNotesToAnswer = () => {
    setAnswer(notes);
    setNotes('');
  };

  const playOwn = () => {
    if (!read?.ok) return;
    const pack = packFromOwnAnswer(read.pack, notesLang);
    savePack(pack);
    props.onPlay(pack);
  };

  useEffect(() => () => abort.current?.abort(), []);

  const generate = async () => {
    saveApiKey(apiKey);
    setError(undefined);
    setSteps(waiting());
    setPhase('working');
    const controller = new AbortController();
    abort.current = controller;
    try {
      const generated = await generateOwnPack({
        notes,
        lang: notesLang,
        apiKey,
        signal: controller.signal,
        onProgress: ({ step, state, count }: Progress) =>
          setSteps((s) => ({ ...s, [step]: { state, ...(count === undefined ? {} : { count }) } })),
      });
      if (controller.signal.aborted) return;
      savePack(generated.pack);
      setResult(generated);
      setPhase('ready');
    } catch (caught) {
      if (controller.signal.aborted) return;
      setError(caught instanceof OwnPackError ? caught.code : 'busy');
      setPhase('form');
    }
  };

  const cancel = () => {
    abort.current?.abort();
    setPhase('form');
  };

  if (phase === 'working') {
    return (
      <div className="panel own enter" data-testid="own-progress" aria-live="polite">
        <h2>
          <WandSparkles size="1em" aria-hidden className="icon" /> {text.title}
        </h2>
        <p className="own-intro">{text.working}</p>
        <ol className="own-steps">
          {STEPS.map((step) => {
            const { state, count } = steps[step];
            const Icon =
              state === 'done' ? CircleCheck : state === 'active' ? LoaderCircle : Circle;
            return (
              <li key={step} className={`own-step ${state}`} data-step={step} data-state={state}>
                <Icon
                  size="1.2em"
                  aria-hidden
                  className={`icon${state === 'active' ? ' spin' : ''}`}
                />
                <span className="own-step-name">{text.steps[step]}</span>
                {state === 'done' && count !== undefined && (
                  <span className="own-step-count">{fill(text.counts[step], { n: count })}</span>
                )}
              </li>
            );
          })}
        </ol>
        <button type="button" className="link-button" onClick={cancel}>
          {text.cancel}
        </button>
      </div>
    );
  }

  if (phase === 'ready' && result) {
    const { stats, pack } = result;
    return (
      <div className="panel own enter" data-testid="own-ready">
        <CircleCheck size="2em" aria-hidden className="icon big-icon" />
        <h2>{text.readyTitle}</h2>
        <p className="own-pack-title" dir="auto">
          {pack.manifest.title}
        </p>
        <p className="own-intro">
          {fill(text.ready, {
            facts: stats.facts,
            questions: stats.kept,
            types: Object.keys(stats.types).length,
          })}
          {stats.flagged > 0 && <> {fill(text.dropped, { n: stats.flagged })}</>}
          {!stats.reviewed && <> {text.unchecked}</>}
        </p>
        <div className="panel-actions">
          <button
            type="button"
            className="play"
            onClick={() => props.onPlay(pack)}
            data-testid="own-play"
          >
            <Play size="1em" aria-hidden className="icon" /> {text.play}
          </button>
          <button type="button" className="link-button" onClick={props.onBack}>
            {text.back}
          </button>
        </div>
      </div>
    );
  }

  const Back = isRtl(props.lang) ? ArrowRight : ArrowLeft;
  return (
    <form
      className="panel own enter"
      data-testid="own-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === 'key') void generate();
      }}
    >
      <h2>
        <WandSparkles size="1em" aria-hidden className="icon" /> {text.title}
      </h2>
      <p className="own-intro">{text.intro}</p>

      <fieldset className="own-mode">
        {(['own-ai', 'key'] as const).map((m) => (
          <label key={m} className={`own-mode-choice${mode === m ? ' active' : ''}`}>
            <input
              type="radio"
              name="own-mode"
              checked={mode === m}
              onChange={() => setMode(m)}
              data-testid={`own-mode-${m}`}
            />
            <span>
              <b>
                {m === 'own-ai' ? (
                  <Bot size="1em" aria-hidden className="icon" />
                ) : (
                  <KeyRound size="1em" aria-hidden className="icon" />
                )}{' '}
                {m === 'own-ai' ? text.modeOwn : text.modeKey}
              </b>
              <small>{m === 'own-ai' ? text.modeOwnSub : text.modeKeySub}</small>
            </span>
          </label>
        ))}
      </fieldset>

      <label className="own-field">
        <span className="own-label">
          {text.notes}
          <small className="own-chars" dir="ltr">
            {notes.length} / {notesLimit}
          </small>
        </span>
        <textarea
          value={notes}
          onChange={(e) => changeNotes(e.target.value)}
          rows={5}
          dir="auto"
          lang={notesLang}
          placeholder={text.notesPlaceholder}
          data-testid="own-notes"
        />
      </label>

      {cut && (
        <p className="own-error" role="alert" data-testid="own-notes-cut">
          <AlertCircle size="1.1em" aria-hidden className="icon" />{' '}
          {fill(text.notesCut, { limit: OWN_AI_MAX_CHARS })}
        </p>
      )}
      {mode === 'key' && notes.length > MAX_NOTES && (
        <small className="own-muted" data-testid="own-key-cut">
          {fill(text.keyCut, { limit: MAX_NOTES })}
        </small>
      )}
      {notesAreAnswer && (
        <p className="own-ok" role="status" data-testid="own-notes-answer">
          <CircleCheck size="1em" aria-hidden className="icon" /> {text.looksLikeAnswer}{' '}
          <button
            type="button"
            className="secondary"
            onClick={moveNotesToAnswer}
            data-testid="own-use-answer"
          >
            {text.useAsAnswer}
          </button>
        </p>
      )}

      <div className="own-row">
        <fieldset className="own-lang">
          <legend className="own-label">{text.language}</legend>
          {(['ar', 'en'] as const).map((l) => (
            <button
              key={l}
              type="button"
              lang={l}
              className={l === notesLang ? 'active' : ''}
              aria-pressed={l === notesLang}
              onClick={() => setNotesLang(l)}
              data-testid={`own-lang-${l}`}
            >
              {l === 'ar' ? 'العربية' : 'English'}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          className="secondary"
          onClick={() => setNotes(SAMPLE_NOTES[notesLang])}
          data-testid="own-sample"
        >
          {text.sample}
        </button>
      </div>

      {mode === 'own-ai' && (
        <div className="own-ai-steps">
          <span className="own-label">{text.step1}</span>
          <div className="own-row">
            <button
              type="button"
              className="secondary"
              disabled={!notes.trim()}
              onClick={() => void copyPrompt()}
              data-testid="own-copy"
            >
              <ClipboardCopy size="1em" aria-hidden className="icon" /> {text.copyPrompt}
            </button>
            {copied === 'yes' && (
              <small className="own-ok" role="status">
                {text.copied}
              </small>
            )}
          </div>
          {!notes.trim() && (
            <small className="own-muted" data-testid="own-need-notes">
              {text.ownNeedNotes}
            </small>
          )}
          {!enoughNotes && notes.trim() && (
            <small className={tried ? 'own-error' : 'own-muted'} role={tried ? 'alert' : undefined}>
              {text.ownTooShort}
            </small>
          )}
          <details className="own-prompt" open={copied === 'failed'}>
            <summary>{copied === 'failed' ? text.copyFailed : text.showPrompt}</summary>
            <textarea readOnly rows={6} dir="ltr" value={prompt} data-testid="own-prompt" />
          </details>
          <label className="own-field">
            <span className="own-label">{text.step2}</span>
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              rows={5}
              dir="ltr"
              spellCheck={false}
              placeholder={text.answerPlaceholder}
              data-testid="own-answer"
            />
          </label>
          {read?.ok && (
            <p className="own-ok" role="status" data-testid="own-found">
              <CircleCheck size="1em" aria-hidden className="icon" />{' '}
              {fill(text.found, {
                facts: read.pack.facts.length,
                lessons: read.pack.lessons.length,
                questions: read.pack.questions.length,
              })}
              {read.pack.skipped.length > 0 && (
                <> {fill(text.leftOut, { n: read.pack.skipped.length })}</>
              )}
            </p>
          )}
          {read && !read.ok && read.problem !== 'empty' && (
            <p className="own-error" role="alert" data-testid="own-answer-problem">
              <AlertCircle size="1.1em" aria-hidden className="icon" />{' '}
              {fill(text.problems[read.problem] ?? '', { detail: read.detail })}
            </p>
          )}
          <p className="own-privacy">
            <Lock size="1em" aria-hidden className="icon" />
            <span>{text.ownPrivacy}</span>
          </p>
          <div className="own-actions">
            <button type="button" className="link-button" onClick={props.onBack}>
              <Back size="1em" aria-hidden className="icon" /> {text.back}
            </button>
            <button
              type="button"
              className="play"
              disabled={!read?.ok || read.pack.questions.length < 3}
              onClick={playOwn}
              data-testid="own-play-answer"
            >
              <Play size="1em" aria-hidden className="icon" /> {text.makeOwn}
            </button>
          </div>
        </div>
      )}

      {mode === 'key' && (
        <label className="own-field">
          <span className="own-label">
            <KeyRound size="1em" aria-hidden className="icon" /> {text.key}
            <a href={KEY_URL} target="_blank" rel="noreferrer" className="own-key-link">
              {text.keyLink} <ExternalLink size="0.9em" aria-hidden />
            </a>
          </span>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={text.keyPlaceholder}
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            data-testid="own-key"
          />
        </label>
      )}

      {mode === 'key' && (
        <p className="own-privacy">
          <Lock size="1em" aria-hidden className="icon" />
          <span>
            {text.privacy} <span className="own-muted">{text.keyKept}</span>
          </span>
        </p>
      )}

      {error && (
        <p className="own-error" role="alert" data-testid="own-error" data-code={error}>
          <AlertCircle size="1.1em" aria-hidden className="icon" /> {text.errors[error]}
        </p>
      )}

      {mode === 'key' && (
        <div className="own-actions">
          <button type="button" className="link-button" onClick={props.onBack}>
            <Back size="1em" aria-hidden className="icon" /> {text.back}
          </button>
          <button type="submit" className="play" data-testid="own-generate">
            <WandSparkles size="1em" aria-hidden className="icon" />{' '}
            {error ? text.retry : text.generate}
          </button>
        </div>
      )}
    </form>
  );
}
