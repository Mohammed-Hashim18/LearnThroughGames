import type { ReviewBadge } from '@game-learning/content';
import { format, LOCALES } from '@game-learning/locales';
import type { Answer, ChallengeView } from '@game-learning/protocol';
import {
  BadgeCheck,
  BookOpen,
  CalendarDays,
  ChartColumn,
  CircleArrowUp,
  ClipboardCheck,
  Copy,
  FileText,
  Flame,
  FolderOpen,
  Gamepad2,
  Languages,
  Lightbulb,
  Lock,
  Map as MapIcon,
  Plug,
  Settings as SettingsIcon,
  Share2,
  Smartphone,
  Sparkles,
  Star,
  TriangleAlert,
} from 'lucide-react';
import { type CSSProperties, useEffect, useState } from 'react';
import type {
  CheckAnswer,
  CheckStatus,
  HomeAction,
  HomeBridge,
  HomeStatus,
} from '../../shared/home-bridge.ts';
import { AskPanel } from './AskPanel.tsx';
import { DailyCard } from './DailyCard.tsx';
import { RaceSection } from './Race.tsx';

declare global {
  interface Window {
    gameLearningHome: HomeBridge;
  }
}

const api = window.gameLearningHome;

/** Player-facing text, from @game-learning/locales. */
const TEXT = { ar: LOCALES.ar.home, en: LOCALES.en.home };

/** "Checked by a teacher" (who, when), or how many new questions are not reviewed. */
function Badge({ badge, lang }: { badge: ReviewBadge | undefined; lang: 'ar' | 'en' }) {
  const t = LOCALES[lang].review.badge;
  if (badge?.state === 'checked') {
    const by = badge.reviewer ? ` · ${format(t.by, { name: badge.reviewer })}` : '';
    return (
      <span className="review-badge checked">
        <BadgeCheck size="1em" aria-hidden className="icon" /> {t.checked}
        <bdi>{by}</bdi> · <bdi>{badge.date.slice(0, 10)}</bdi>
      </span>
    );
  }
  if (badge?.state === 'outdated') {
    return (
      <span className="review-badge outdated">
        <TriangleAlert size="1em" aria-hidden className="icon" />{' '}
        {format(t.outdated, { count: badge.notReviewed })}
      </span>
    );
  }
  return null;
}

export function HomeApp() {
  const [status, setStatus] = useState<HomeStatus>();
  useEffect(() => {
    void api.status().then(setStatus);
    return api.onChanged(setStatus);
  }, []);
  if (!status) return null;

  const lang = status.language.startsWith('ar') ? 'ar' : 'en';
  const t = TEXT[lang];
  const act = (action: HomeAction, value?: string) => void api.act(action, value);
  const lock = status.locked ? <Lock size="1em" aria-hidden className="icon" /> : null;

  return (
    <main dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="home">
      <header className="home-top">
        <div className="brand">
          <span className="orb" aria-hidden="true" />
          <h1>
            Game Learning <small>{status.version}</small>
          </h1>
        </div>
        <fieldset className="lang-switch" aria-label={t.language}>
          <Languages size="1em" aria-hidden className="icon" />
          <button
            type="button"
            lang="ar"
            aria-pressed={lang === 'ar'}
            className={lang === 'ar' ? 'primary' : ''}
            onClick={() => act('language', 'ar')}
          >
            العربية
          </button>
          <button
            type="button"
            lang="en"
            aria-pressed={lang === 'en'}
            className={lang === 'en' ? 'primary' : ''}
            onClick={() => act('language', 'en')}
          >
            English
          </button>
        </fieldset>
      </header>

      {status.updateReady && (
        <section className="status ok update">
          <span>
            <CircleArrowUp size="1em" aria-hidden className="icon" /> {t.updateReady}{' '}
            {status.updateReady}
          </span>
          <button type="button" className="primary" onClick={() => act('installUpdate')}>
            {t.restartToUpdate}
          </button>
        </section>
      )}

      <section className={`status game-status ${status.game ? 'ok' : ''}`} role="status">
        <span className="pulse" aria-hidden="true" />
        <Gamepad2 size="1.1em" aria-hidden className="icon" />{' '}
        <span>{status.game ? `${t.connected} ${status.game}` : t.noGame}</span>
      </section>

      <section className="hero" aria-label={t.studying}>
        <div className="hero-pack">
          <span className="eyebrow">
            <BookOpen size="1em" aria-hidden className="icon" /> {t.studying}
          </span>
          <p className="pack-title" dir="auto">
            {status.pack.title}
          </p>
          <p className="pack-meta">
            <small>
              · {status.pack.questions} {t.questions}
            </small>
            <Badge badge={status.pack.review} lang={lang} />
          </p>
          <div className="hero-fields">
            <label className="mini-field">
              <span>{t.player}</span>
              <select
                value={status.activePlayer}
                disabled={status.locked}
                onChange={(e) => act('player', e.target.value)}
              >
                {status.players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mini-field">
              <span>{t.template}</span>
              <select
                value={status.preset}
                disabled={status.locked}
                onChange={(e) => act('template', e.target.value)}
              >
                {status.templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id} title={tpl.description}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            </label>
            {status.lessons.length > 1 && (
              <label className="mini-field wide">
                <span>{t.focus}</span>
                <select
                  value={status.focusLesson}
                  disabled={status.locked}
                  onChange={(e) => act('focus', e.target.value)}
                  data-testid="focus"
                >
                  <option value="">{t.focusAll}</option>
                  {status.lessons.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
        <div className="stats hero-stats">
          <div className="stat">
            <Star size="1.1em" aria-hidden className="icon gold" />
            <b>{status.xp}</b>
            {t.xp}
          </div>
          <div className="stat">
            <Flame size="1.1em" aria-hidden className="icon flame" />
            <b>{status.streak}</b>
            {t.streak}
          </div>
          {status.today && (
            <div
              className={`stat goal${status.today.answered >= status.today.goal ? ' met' : ''}`}
              style={
                {
                  '--goal': `${Math.min(1, status.today.answered / Math.max(1, status.today.goal)) * 360}deg`,
                } as CSSProperties
              }
            >
              <span className="ring" aria-hidden="true" />
              <b>
                {Math.min(status.today.answered, status.today.goal)}/{status.today.goal}
                {status.today.answered >= status.today.goal ? ' ✓' : ''}
              </b>
              {t.today}
            </div>
          )}
        </div>
      </section>
      {status.locked && (
        <p className="note locked-note">
          <Lock size="1em" aria-hidden className="icon" /> {t.locked}
        </p>
      )}

      <div className="home-grid">
        <div className="col">
          {status.daily && <DailyCard api={api} daily={status.daily} lang={lang} />}
          <AskPanel
            className="home-ask"
            language={lang}
            hotkey={status.ask.hotkey}
            reduceMotion={status.ask.reduceMotion}
          />
          <LearningCheck lang={lang} />
        </div>

        <div className="col">
          <nav className="tiles-group" aria-label={t.progress}>
            <div className="actions tiles">
              <button type="button" className="tile" onClick={() => act('progress')}>
                <ChartColumn size="1.3em" aria-hidden className="icon" /> {t.progress}
              </button>
              <button type="button" className="tile" onClick={() => act('map')}>
                <MapIcon size="1.3em" aria-hidden className="icon" /> {t.map}
              </button>
              <button type="button" className="tile" onClick={() => act('weekly')}>
                <CalendarDays size="1.3em" aria-hidden className="icon" /> {t.weekly}
              </button>
              <button
                type="button"
                className="tile"
                disabled={status.locked}
                onClick={() => act('phone')}
              >
                <Smartphone size="1.3em" aria-hidden className="icon" /> {t.phone}
                {lock}
              </button>
            </div>
          </nav>

          <section className="panel packs-panel">
            <div className="actions list-actions">
              <button
                type="button"
                className="primary"
                disabled={status.locked}
                onClick={() => act('makePack')}
              >
                <Sparkles size="1em" aria-hidden className="icon" /> {t.makePack}
                {lock}
              </button>
              <button type="button" disabled={status.locked} onClick={() => act('choosePack')}>
                <BookOpen size="1em" aria-hidden className="icon" /> {t.pack}
                {lock}
              </button>
              <button type="button" disabled={status.locked} onClick={() => act('openPackFile')}>
                <FolderOpen size="1em" aria-hidden className="icon" /> {t.openPackFile}
                {lock}
              </button>
              <button type="button" onClick={() => act('sharePack')}>
                <Share2 size="1em" aria-hidden className="icon" /> {t.sharePack}
              </button>
              <button type="button" onClick={() => act('review')}>
                <ClipboardCheck size="1em" aria-hidden className="icon" /> {t.review}
                {lock}
              </button>
              <button type="button" disabled={status.locked} onClick={() => act('translatePack')}>
                <Languages size="1em" aria-hidden className="icon" /> {t.translatePack}
                {lock}
              </button>
            </div>

            {status.myPacks.length > 0 && (
              <section className="my-packs" aria-labelledby="my-packs-title">
                <h2 id="my-packs-title">{t.myPacks}</h2>
                <p className="note">{t.myPacksNote}</p>
                <ul>
                  {status.myPacks.map((p) => (
                    <li key={p.dir}>
                      <span dir="auto" className="title">
                        {p.title}
                      </span>
                      <small>
                        {p.questions} {t.questions} <Badge badge={p.review} lang={lang} />
                      </small>
                      {p.current ? (
                        <span className="current">{t.studyingNow}</span>
                      ) : (
                        <button
                          type="button"
                          disabled={status.locked}
                          aria-label={`${t.studyThis}: ${p.title}`}
                          onClick={() => act('usePack', p.dir)}
                        >
                          {t.studyThis}
                          {lock}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </section>

          <div className="actions setup-actions">
            <button type="button" onClick={() => act('settings')}>
              <SettingsIcon size="1em" aria-hidden className="icon" /> {t.settings}
              {lock}
            </button>
            <button type="button" onClick={() => act('openLog')}>
              <FileText size="1em" aria-hidden className="icon" /> {t.log}
            </button>
          </div>
        </div>
      </div>

      <RaceSection race={status.race} lang={lang} act={act} />

      <div className="home-foot">
        <p className="note">
          <Lightbulb size="1em" aria-hidden className="icon" /> {t.inGame}
        </p>
        {status.connect && (
          <details className="connect">
            <summary>
              <Plug size="1em" aria-hidden className="icon" /> {t.connectGame}
            </summary>
            <p className="note">{t.connectHelp}</p>
            <p className="connect-line">
              <code dir="ltr">
                /gl_connect {status.connect.port} {status.connect.token}
              </code>
              <button type="button" onClick={() => act('copyConnect')}>
                <Copy size="1em" aria-hidden className="icon" /> {t.copy}
              </button>
            </p>
            <p className="note">{t.connectNote}</p>
          </details>
        )}
        <p className="note">{t.background}</p>
        <button type="button" className="quit" onClick={() => act('quit')}>
          {t.quit}
        </button>
      </div>
    </main>
  );
}

type HomeText = (typeof TEXT)['en'];

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

/**
 * The learning check: the same 5 questions now and after playing, so the learner (or a parent,
 * a teacher) sees what was learned. No right or wrong is shown until the end, so it measures.
 */
function LearningCheck({ lang }: { lang: 'ar' | 'en' }) {
  const t: HomeText = TEXT[lang];
  const [status, setStatus] = useState<CheckStatus>();
  const [questions, setQuestions] = useState<{ id: string; view: ChallengeView }[]>();
  const [answers, setAnswers] = useState<CheckAnswer[]>([]);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void api.checkStatus().then(setStatus);
  }, []);
  if (!status) return null;
  const { summary } = status;
  const score = (r?: { right: number; total: number }) => (r ? `${r.right}/${r.total}` : '-');

  const begin = async () => {
    const check = await api.checkQuestions();
    setAnswers([]);
    setDone(false);
    setQuestions(check.questions);
  };
  const give = async (answer: Answer | null) => {
    const current = questions?.[answers.length];
    if (!current || !questions) return;
    const next = [...answers, { id: current.id, answer }];
    setAnswers(next);
    if (next.length === questions.length) {
      setStatus(await api.checkSubmit(next));
      setDone(true);
    }
  };
  const copy = () => {
    void navigator.clipboard.writeText(status.report).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    });
  };

  const current = questions && !done ? questions[answers.length] : undefined;
  return (
    <section className="check" data-testid="learning-check">
      <h2>
        <ClipboardCheck size="1em" aria-hidden className="icon" /> {t.checkTitle}
      </h2>
      {questions && questions.length === 0 && <p className="note">{t.checkNoQuestions}</p>}
      {current && questions && (
        <div className="check-question" data-testid="check-question">
          <small>{fill(t.checkQuestion, { n: answers.length + 1, total: questions.length })}</small>
          <p className="check-prompt">{current.view.prompt}</p>
          <div className="check-choices">
            {current.view.kind === 'multiple-choice' &&
              current.view.choices.map((choice, index) => (
                <button
                  key={choice}
                  type="button"
                  onClick={() => void give({ kind: 'choice', index })}
                >
                  {choice}
                </button>
              ))}
            {current.view.kind === 'true-false' &&
              ([true, false] as const).map((value) => (
                <button
                  key={String(value)}
                  type="button"
                  onClick={() => void give({ kind: 'boolean', value })}
                >
                  {value ? LOCALES[lang].overlay.true : LOCALES[lang].overlay.false}
                </button>
              ))}
          </div>
          <button type="button" className="link" onClick={() => void give(null)}>
            {t.checkSkip}
          </button>
        </div>
      )}
      {!current && (
        <>
          {done && summary.latest && (
            <p className="check-result" data-testid="check-result">
              <b>
                {fill(t.checkDone, { right: summary.latest.right, total: summary.latest.total })}
              </b>
              {summary.checks > 1 && (
                <>
                  {' '}
                  {fill(t.checkCompare, {
                    first: score(summary.first),
                    latest: score(summary.latest),
                  })}
                </>
              )}
            </p>
          )}
          {!done && summary.checks === 0 && <p className="note">{t.checkIntro}</p>}
          {summary.checks > 0 && (
            <div className="stats check-stats">
              <div>
                <b>{score(summary.first)}</b>
                {t.checkFirst}
              </div>
              <div>
                <b>{score(summary.latest)}</b>
                {t.checkLatest}
              </div>
              {summary.gain !== undefined && (
                <div className={summary.gain > 0 ? 'up' : ''}>
                  <b>
                    {summary.gain > 0 ? '+' : ''}
                    {summary.gain}
                  </b>
                  {t.checkChange}
                </div>
              )}
            </div>
          )}
          <div className="actions">
            <button
              type="button"
              className="primary"
              onClick={() => void begin()}
              data-testid="check-start"
            >
              {summary.checks === 0 ? t.checkStart : t.checkAgain}
            </button>
            {summary.checks > 0 && (
              <button type="button" onClick={copy}>
                {copied ? t.checkCopied : t.checkCopy}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
