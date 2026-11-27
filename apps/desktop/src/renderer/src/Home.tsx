import { LOCALES } from '@game-learning/locales';
import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  CircleArrowUp,
  Copy,
  FileText,
  Gamepad2,
  Languages,
  Lightbulb,
  Lock,
  Plug,
  Settings as SettingsIcon,
  Smartphone,
  Star,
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
        </span>
      </div>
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
        <button type="button" onClick={() => act('openLog')}>
          <FileText size="1em" aria-hidden className="icon" /> {t.log}
        </button>
      </div>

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
    </main>
  );
}
