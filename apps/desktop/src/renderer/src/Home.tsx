import type { ReviewBadge } from '@game-learning/content';
import { format, LOCALES } from '@game-learning/locales';
import {
  BadgeCheck,
  BookOpen,
  CalendarDays,
  ChartColumn,
  CircleArrowUp,
  ClipboardCheck,
  FileText,
  FolderOpen,
  Gamepad2,
  Languages,
  Lightbulb,
  Lock,
  Settings as SettingsIcon,
  Share2,
  Smartphone,
  Sparkles,
  Star,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { HomeAction, HomeBridge, HomeStatus } from '../../shared/home-bridge.ts';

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
      <h1>
        <Star size="1em" aria-hidden className="icon" /> Game Learning{' '}
        <small>{status.version}</small>
      </h1>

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

      <section className={`status ${status.game ? 'ok' : ''}`}>
        <Gamepad2 size="1em" aria-hidden className="icon" />{' '}
        {status.game ? `${t.connected} ${status.game}` : t.noGame}
      </section>

      <div className="stats">
        <div>
          <b>{status.xp}</b>
          {t.xp}
        </div>
        <div>
          <b>{status.streak}</b>
          {t.streak}
        </div>
        {status.today && (
          <div>
            <b>
              {Math.min(status.today.answered, status.today.goal)}/{status.today.goal}
              {status.today.answered >= status.today.goal ? ' ✓' : ''}
            </b>
            {t.today}
          </div>
        )}
      </div>

      <div className="field">
        <span className="label">
          <Languages size="1em" aria-hidden className="icon" /> {t.language}
        </span>
        <span className="lang-switch">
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
        </span>
      </div>
      <div className="field">
        <span className="label">{t.player}</span>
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
      </div>
      <div className="field">
        <span className="label">{t.studying}</span>
        <span>
          {status.pack.title}{' '}
          <small>
            · {status.pack.questions} {t.questions}
          </small>
          <Badge badge={status.pack.review} lang={lang} />
        </span>
      </div>
      {status.lessons.length > 1 && (
        <div className="field">
          <span className="label">{t.focus}</span>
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
        </div>
      )}
      <div className="field">
        <span className="label">{t.template}</span>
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
      </div>
      {status.locked && (
        <p className="note">
          <Lock size="1em" aria-hidden className="icon" /> {t.locked}
        </p>
      )}

      <div className="actions">
        <button type="button" className="primary" onClick={() => act('settings')}>
          <SettingsIcon size="1em" aria-hidden className="icon" /> {t.settings}
          {lock}
        </button>
        <button type="button" onClick={() => act('progress')}>
          <ChartColumn size="1em" aria-hidden className="icon" /> {t.progress}
        </button>
        <button type="button" onClick={() => act('weekly')}>
          <CalendarDays size="1em" aria-hidden className="icon" /> {t.weekly}
        </button>
        <button type="button" disabled={status.locked} onClick={() => act('phone')}>
          <Smartphone size="1em" aria-hidden className="icon" /> {t.phone}
          {lock}
        </button>
        <button type="button" disabled={status.locked} onClick={() => act('choosePack')}>
          <BookOpen size="1em" aria-hidden className="icon" /> {t.pack}
          {lock}
        </button>
        <button type="button" disabled={status.locked} onClick={() => act('makePack')}>
          <Sparkles size="1em" aria-hidden className="icon" /> {t.makePack}
          {lock}
        </button>
        <button type="button" onClick={() => act('review')}>
          <ClipboardCheck size="1em" aria-hidden className="icon" /> {t.review}
          {lock}
        </button>
        <button type="button" disabled={status.locked} onClick={() => act('openPackFile')}>
          <FolderOpen size="1em" aria-hidden className="icon" /> {t.openPackFile}
          {lock}
        </button>
        <button type="button" onClick={() => act('sharePack')}>
          <Share2 size="1em" aria-hidden className="icon" /> {t.sharePack}
        </button>
        <button type="button" onClick={() => act('openLog')}>
          <FileText size="1em" aria-hidden className="icon" /> {t.log}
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

      <p className="note">
        <Lightbulb size="1em" aria-hidden className="icon" /> {t.inGame}
      </p>
      <p className="note">{t.background}</p>
      <button type="button" className="quit" onClick={() => act('quit')}>
        {t.quit}
      </button>
    </main>
  );
}
