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
  Crown,
  FileText,
  Flame,
  FolderOpen,
  Gamepad2,
  House,
  Languages,
  Lightbulb,
  Lock,
  Map as MapIcon,
  Plug,
  Power,
  Settings as SettingsIcon,
  Share2,
  Smartphone,
  Sparkles,
  Star,
  Swords,
  Target,
  TriangleAlert,
} from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import type {
  CheckAnswer,
  CheckStatus,
  HomeAction,
  HomeBridge,
  HomePage,
  HomeStatus,
} from '../../shared/home-bridge.ts';
import { AskPanel } from './AskPanel.tsx';
import { Companion } from './Companion.tsx';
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

/** Levels from XP: level L needs 100·L more XP to reach L+1 (100, 200, 300…). For show only. */
export function levelOf(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= level * 100) {
    rest -= level * 100;
    level++;
  }
  return { level, into: rest, need: level * 100 };
}

/** The rank name for a level: a new title every 3 levels. */
function rankOf(level: number, ranks: HomeText['ranks']): string {
  const list = [ranks.r1, ranks.r2, ranks.r3, ranks.r4, ranks.r5, ranks.r6];
  return list[Math.min(list.length - 1, Math.floor((level - 1) / 3))] ?? ranks.r1;
}

/** Which game's colours the banner and the companion's costume use. */
function gameTheme(
  game: string | null,
): 'hollow-knight' | 'terraria' | 'luanti' | 'other' | 'none' {
  if (!game) return 'none';
  const name = game.toLowerCase();
  if (name.includes('hollow')) return 'hollow-knight';
  if (name.includes('terraria')) return 'terraria';
  if (name.includes('luanti') || name.includes('minetest')) return 'luanti';
  return 'other';
}

export function HomeApp() {
  const [status, setStatus] = useState<HomeStatus>();
  useEffect(() => {
    void api.status().then(setStatus);
    return api.onChanged(setStatus);
  }, []);
  // Pages (settings, progress…) show next to the side menu: tell the app where the menu is.
  const side = useRef<HTMLElement>(null);
  const ready = status !== undefined;
  const rtl = status?.language.startsWith('ar') ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the menu moves to the other side with the language
  useEffect(() => {
    const element = side.current;
    if (!ready || !element) return;
    const report = () => {
      const box = element.getBoundingClientRect();
      api.side({ x: box.x, y: box.y, width: box.width, height: box.height });
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    observer.observe(document.documentElement);
    window.addEventListener('resize', report);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', report);
    };
  }, [ready, rtl]);
  if (!status) return null;

  const lang = status.language.startsWith('ar') ? 'ar' : 'en';
  const t = TEXT[lang];
  const act = (action: HomeAction, value?: string) => void api.act(action, value);
  const lock = status.locked ? <Lock size="1em" aria-hidden className="icon" /> : null;
  const player = status.players.find((p) => p.id === status.activePlayer)?.name ?? '';
  const { level, into, need } = levelOf(status.xp);
  const theme = gameTheme(status.game);
  const goalMet = !!status.today && status.today.answered >= status.today.goal;
  const page = status.page;
  /** A side menu entry: opens its page, and shows which one is open. */
  const item = (
    target: HomePage | null,
    action: HomeAction,
    icon: ReactNode,
    label: string,
    locked = false,
  ) => (
    <button
      type="button"
      className={`side-item${page === target ? ' active' : ''}`}
      aria-current={page === target ? 'page' : undefined}
      disabled={locked && status.locked}
      onClick={() => act(action)}
    >
      {icon} {label}
      {locked ? lock : null}
    </button>
  );
  const goalShare = status.today
    ? Math.min(1, status.today.answered / Math.max(1, status.today.goal))
    : 0;

  return (
    <div className="shell" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      <aside className="side" ref={side}>
        <div className="brand">
          <span className="orb" aria-hidden="true" />
          <div>
            <b>Game Learning</b>
            <small>{status.version}</small>
          </div>
        </div>

        <div className="side-player">
          <span className="avatar" aria-hidden="true">
            {level}
          </span>
          <div className="side-player-text">
            <b dir="auto">{player}</b>
            <small>
              {t.level} {level} · {rankOf(level, t.ranks)}
            </small>
            <span className="xpbar" aria-hidden="true">
              <span style={{ width: `${(into / need) * 100}%` }} />
            </span>
          </div>
        </div>

        <nav className="side-nav" aria-label={t.navMain}>
          {item(null, 'home', <House size="1.1em" aria-hidden className="icon" />, t.navHome)}
          {item(
            'progress',
            'progress',
            <ChartColumn size="1.1em" aria-hidden className="icon" />,
            t.progress,
          )}
          {item('map', 'map', <MapIcon size="1.1em" aria-hidden className="icon" />, t.map)}
          {item(
            'weekly',
            'weekly',
            <CalendarDays size="1.1em" aria-hidden className="icon" />,
            t.weekly,
          )}
          <span className="side-label">{t.navPacks}</span>
          {item(
            'makePack',
            'makePack',
            <Sparkles size="1.1em" aria-hidden className="icon" />,
            t.navMakePack,
            true,
          )}
          {item(
            'review',
            'review',
            <ClipboardCheck size="1.1em" aria-hidden className="icon" />,
            t.navReview,
          )}
          <span className="side-label">{t.navMore}</span>
          {item(
            'phone',
            'phone',
            <Smartphone size="1.1em" aria-hidden className="icon" />,
            t.phone,
            true,
          )}
          {item(
            'settings',
            'settings',
            <SettingsIcon size="1.1em" aria-hidden className="icon" />,
            t.settings,
          )}
          <button type="button" className="side-item" onClick={() => act('openLog')}>
            <FileText size="1.1em" aria-hidden className="icon" /> {t.log}
          </button>
        </nav>

        <div className="side-foot">
          <fieldset className="lang-switch" aria-label={t.language}>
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
          <button type="button" className="quit" onClick={() => act('quit')}>
            <Power size="1em" aria-hidden className="icon" /> {t.quit}
          </button>
        </div>
      </aside>

      <main className="home" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} hidden={page !== null}>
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

        <section className={`hero theme-${theme}`} aria-labelledby="hero-title">
          <div className="hero-text">
            <span className="eyebrow">{fill(t.greeting, { name: player })}</span>
            <h1 id="hero-title">{status.game ? t.heroPlaying : t.heroReady}</h1>
            <p className="hero-sub">{t.heroSub}</p>
            <div className="hero-actions">
              <button
                type="button"
                className="primary big"
                disabled={status.locked}
                onClick={() => act('makePack')}
              >
                <Sparkles size="1.1em" aria-hidden className="icon" /> {t.makePack}
                {lock}
              </button>
            </div>
          </div>
          <div className="hero-art">
            <span className="hero-stage" aria-hidden="true" />
            <Companion
              mood={goalMet ? 'cheering' : status.game ? 'happy' : 'idle'}
              costume={theme === 'hollow-knight' ? 'hollow-knight' : 'general'}
              entrance="none"
              rtl={lang === 'ar'}
            />
          </div>
        </section>

        <section className="stat-row" aria-label={t.navStats}>
          <div className="tile level-tile">
            <span className="tile-label">
              <Crown size="1em" aria-hidden className="icon" /> {t.level}
            </span>
            <b className="big-num">{level}</b>
            <span className="xpbar wide" aria-hidden="true">
              <span style={{ width: `${(into / need) * 100}%` }} />
            </span>
            <small>{fill(t.toNext, { xp: need - into, level: level + 1 })}</small>
          </div>
          <div className="tile">
            <span className="tile-label">
              <Star size="1em" aria-hidden className="icon gold" /> {t.xp}
            </span>
            <b className="big-num">{status.xp}</b>
            <small>{rankOf(level, t.ranks)}</small>
          </div>
          <div className="tile">
            <span className="tile-label">
              <Flame size="1em" aria-hidden className="icon flame" /> {t.streakTitle}
            </span>
            <b className="big-num">{status.streak}</b>
            <small>{t.streak}</small>
          </div>
          {status.today && (
            <div
              className={`tile goal-tile${goalMet ? ' met' : ''}`}
              style={{ '--goal': `${goalShare * 360}deg` } as CSSProperties}
            >
              <span className="ring" aria-hidden="true">
                <Target size="1.2em" className="icon" />
              </span>
              <div>
                <span className="tile-label">{t.today}</span>
                <b className="big-num">
                  {Math.min(status.today.answered, status.today.goal)}/{status.today.goal}
                  {goalMet ? ' ✓' : ''}
                </b>
              </div>
            </div>
          )}
        </section>
        {status.locked && (
          <p className="note locked-note">
            <Lock size="1em" aria-hidden className="icon" /> {t.locked}
          </p>
        )}

        <div className="home-grid">
          <div className="col">
            <section className="panel quests" aria-labelledby="quests-title">
              <h2 id="quests-title">
                <Swords size="1em" aria-hidden className="icon" /> {t.quests}
              </h2>
              <ul>
                <li className={status.game ? 'done' : ''}>
                  <span className="quest-check" aria-hidden="true" />
                  <span>{t.questPlay}</span>
                  <small>{status.game ? '✓' : '—'}</small>
                </li>
                {status.today && (
                  <li className={goalMet ? 'done' : ''}>
                    <span className="quest-check" aria-hidden="true" />
                    <span>
                      {fill(t.questGoal, { goal: status.today.goal })}
                      <span className="quest-bar" aria-hidden="true">
                        <span style={{ width: `${goalShare * 100}%` }} />
                      </span>
                    </span>
                    <small>
                      {Math.min(status.today.answered, status.today.goal)}/{status.today.goal}
                    </small>
                  </li>
                )}
                {status.daily && (
                  <li className={status.daily.answered ? 'done' : ''}>
                    <span className="quest-check" aria-hidden="true" />
                    <span>{t.questDaily}</span>
                    <small>{status.daily.answered ? '✓' : `+${status.daily.xp} ${t.xp}`}</small>
                  </li>
                )}
              </ul>
            </section>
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
            <section className={`game-card theme-${theme}`} aria-label={t.nowPlaying}>
              <div className="game-art" aria-hidden="true">
                <Gamepad2 size="2.2em" className="icon" />
              </div>
              <div className={`status game-status ${status.game ? 'ok' : ''}`} role="status">
                <span className="pulse" aria-hidden="true" />
                <span>
                  <small className="eyebrow">{status.game ? t.nowPlaying : t.notPlaying}</small>
                  <span className="game-line">
                    {status.game ? `${t.connected} ${status.game}` : t.noGame}
                  </span>
                </span>
              </div>
            </section>

            <section className="panel pack-card" aria-labelledby="pack-title">
              <span className="eyebrow">
                <BookOpen size="1em" aria-hidden className="icon" /> {t.studying}
              </span>
              <p className="pack-title" id="pack-title" dir="auto">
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
              <div className="pack-actions">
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
        </div>
      </main>
    </div>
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
