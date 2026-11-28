import { format, LOCALES } from '@game-learning/locales';
import { BookOpen, Check, ClipboardCopy, Languages, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  MakePackBridge,
  NotesLanguage,
  TranslateCheck,
  TranslateResult,
  TranslateSource,
} from '../../shared/make-pack-bridge.ts';

const TEXT = { ar: LOCALES.ar.makePack.translate, en: LOCALES.en.makePack.translate };

/**
 * "Translate a pack": the person copies one prompt per part into their own AI chat and pastes
 * each answer back. Answers are checked against the original as they are pasted; nothing is
 * written until "Make the translated pack".
 */
export function TranslatePack({
  api,
  lang,
  locked,
  onBack,
}: {
  api: MakePackBridge;
  lang: NotesLanguage;
  locked: boolean;
  onBack: () => void;
}) {
  const t = TEXT[lang];
  const [sources, setSources] = useState<TranslateSource[]>();
  const [chosen, setChosen] = useState<string>();
  const [answers, setAnswers] = useState<string[]>([]);
  const [copiedPart, setCopiedPart] = useState<number>();
  const [check, setCheck] = useState<TranslateCheck>();
  const [result, setResult] = useState<TranslateResult>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api.translateSources().then((list) => {
      setSources(list);
      setChosen((c) => c ?? list[0]?.dir);
    });
  }, [api]);

  const source = sources?.find((s) => s.dir === chosen);

  // A new pack starts with empty answer boxes, one per part.
  useEffect(() => {
    setAnswers(source ? Array.from({ length: source.parts }, () => '') : []);
    setCopiedPart(undefined);
    setResult(undefined);
  }, [source]);

  // The answers are checked as they change (nothing is written).
  useEffect(() => {
    if (!source || answers.every((a) => !a.trim())) {
      setCheck(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      void api.translateCheck(source.dir, answers).then((c) => {
        if (current) setCheck(c);
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, source, answers]);

  const copy = async (part: number) => {
    if (!source) return;
    if (await api.translateCopy(source.dir, part)) setCopiedPart(part);
  };
  const make = async () => {
    if (!source) return;
    setBusy(true);
    try {
      setResult(await api.translateMake(source.dir, answers));
    } finally {
      setBusy(false);
    }
  };

  const names = t.languages;
  return (
    <>
      <h1>
        <Languages size="1em" aria-hidden className="icon" /> {t.title}
      </h1>
      <p className="note">{t.intro}</p>
      <p>
        <button type="button" className="link" onClick={onBack}>
          {t.back}
        </button>
      </p>
      {locked && (
        <p className="callout warn">
          <Lock size="1em" aria-hidden className="icon" /> {LOCALES[lang].makePack.locked}
        </p>
      )}
      {sources && sources.length === 0 && <p className="callout warn">{t.none}</p>}

      {result?.ok ? (
        <section className="result" aria-live="polite">
          <h2>
            <Check size="1em" aria-hidden className="icon ok" />{' '}
            {format(t.made, { title: result.title, questions: result.questions })}
          </h2>
          {result.leftOut.length > 0 && (
            <p className="note">{format(t.leftOut, { count: result.leftOut.length })}</p>
          )}
          <p className="callout">{t.quality}</p>
          <button
            type="button"
            className="primary"
            disabled={locked}
            onClick={() => void api.study(result.dir)}
          >
            <BookOpen size="1em" aria-hidden className="icon" /> {t.study}
          </button>
        </section>
      ) : (
        sources &&
        sources.length > 0 && (
          <>
            <label className="stack">
              <span className="label">{t.choose}</span>
              <select
                aria-label={t.choose}
                value={chosen}
                onChange={(e) => setChosen(e.target.value)}
              >
                {sources.map((s) => (
                  <option key={s.dir} value={s.dir}>
                    {s.title}
                    {s.studying ? ` (${t.studying})` : ''}
                  </option>
                ))}
              </select>
            </label>
            {source && (
              <>
                <p className="note">
                  {format(t.info, {
                    from: names[source.language],
                    to: names[source.to],
                    questions: source.questions,
                  })}
                </p>
                {source.parts > 1 && (
                  <p className="note">{format(t.partsNote, { parts: source.parts })}</p>
                )}
                {answers.map((answer, i) => {
                  const n = i + 1;
                  return (
                    <section className="own-ai" key={`${source.dir}-${n}`}>
                      {source.parts > 1 && (
                        <span className="label">{format(t.part, { n, total: source.parts })}</span>
                      )}
                      <span className="row">
                        <button type="button" onClick={() => void copy(n)}>
                          <ClipboardCopy size="1em" aria-hidden className="icon" />{' '}
                          {format(t.copy, { n })}
                        </button>
                        {copiedPart === n && (
                          <small className="ok" role="status">
                            <Check size="1em" aria-hidden className="icon" /> {t.copied}
                          </small>
                        )}
                      </span>
                      <textarea
                        aria-label={format(t.answerPlaceholder, { n })}
                        dir="ltr"
                        rows={5}
                        spellCheck={false}
                        value={answer}
                        placeholder={format(t.answerPlaceholder, { n })}
                        onChange={(e) =>
                          setAnswers((list) => list.map((a, j) => (j === i ? e.target.value : a)))
                        }
                      />
                    </section>
                  );
                })}
                {check?.ok === true && (
                  <p className="callout ok-box" role="status">
                    <Check size="1em" aria-hidden className="icon ok" />{' '}
                    {format(t.ok, { questions: check.questions })}
                    {check.leftOut.length > 0 && (
                      <> {format(t.leftOut, { count: check.leftOut.length })}</>
                    )}
                  </p>
                )}
                {check?.ok === false && check.problem !== 'empty' && (
                  <p className="callout warn" role="alert">
                    {format(t.problems[check.problem], { detail: check.detail })}
                  </p>
                )}
                {result?.ok === false && (
                  <p className="callout warn" role="alert">
                    {t.failed}
                  </p>
                )}
                <p className="callout privacy">
                  <ShieldCheck size="1em" aria-hidden className="icon" /> {t.sent}
                </p>
                <button
                  type="button"
                  className="primary"
                  disabled={locked || busy || check?.ok !== true}
                  onClick={() => void make()}
                >
                  <Languages size="1em" aria-hidden className="icon" /> {t.make}
                </button>
              </>
            )}
          </>
        )
      )}
    </>
  );
}
