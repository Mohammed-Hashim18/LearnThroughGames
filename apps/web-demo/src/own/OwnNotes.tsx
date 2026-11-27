import type { Lang } from '@game-learning/locales';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Circle,
  CircleCheck,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  Lock,
  Play,
  WandSparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { RawPack } from '../packs.ts';
import { demoText, isRtl } from '../text.ts';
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
  const [notesLang, setNotesLang] = useState<NotesLanguage>(props.lang);
  const [apiKey, setApiKey] = useState(loadApiKey);
  const [phase, setPhase] = useState<'form' | 'working' | 'ready'>('form');
  const [steps, setSteps] = useState<Steps>(waiting);
  const [error, setError] = useState<ErrorCode | undefined>();
  const [result, setResult] = useState<GenerateResult | undefined>();
  const abort = useRef<AbortController | undefined>(undefined);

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
        void generate();
      }}
    >
      <h2>
        <WandSparkles size="1em" aria-hidden className="icon" /> {text.title}
      </h2>
      <p className="own-intro">{text.intro}</p>

      <label className="own-field">
        <span className="own-label">
          {text.notes}
          <small className="own-chars" dir="ltr">
            {notes.length} / {MAX_NOTES}
          </small>
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value.slice(0, MAX_NOTES))}
          maxLength={MAX_NOTES}
          rows={5}
          dir="auto"
          lang={notesLang}
          placeholder={text.notesPlaceholder}
          data-testid="own-notes"
        />
      </label>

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

      <p className="own-privacy">
        <Lock size="1em" aria-hidden className="icon" />
        <span>
          {text.privacy} <span className="own-muted">{text.keyKept}</span>
        </span>
      </p>

      {error && (
        <p className="own-error" role="alert" data-testid="own-error" data-code={error}>
          <AlertCircle size="1.1em" aria-hidden className="icon" /> {text.errors[error]}
        </p>
      )}

      <div className="own-actions">
        <button type="button" className="link-button" onClick={props.onBack}>
          <Back size="1em" aria-hidden className="icon" /> {text.back}
        </button>
        <button type="submit" className="play" data-testid="own-generate">
          <WandSparkles size="1em" aria-hidden className="icon" />{' '}
          {error ? text.retry : text.generate}
        </button>
      </div>
    </form>
  );
}
