import type { Lang } from '@game-learning/locales';
import type { HubToClient } from '@game-learning/protocol';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Clapperboard,
  CodeXml,
  Download,
  Heart,
  House,
  Lightbulb,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
  Star,
  WandSparkles,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Game, type Hud, MAX_HEARTS } from './game/game.ts';
import { VIEW_H, VIEW_W } from './game/level.ts';
import { render } from './game/render.ts';
import { LIVE_AGREED_KEY, LiveButton, LiveCaption, LiveConsent } from './live/LiveVoice.tsx';
import { useDemoLive } from './live/useDemoLive.ts';
import { type DemoPack, loadPack, type RawPack, toDemoPack } from './packs.ts';
import { DemoSession } from './session.ts';
import { LocalStorageProgressStore } from './store.ts';
import { demoText, isRtl, LINKS, t } from './text.ts';
import { runTour, TOUR_STEPS, type TourStep } from './tour.ts';
import { type Card, type CardActions, CardView } from './ui/Cards.tsx';
import { Companion } from './ui/Companion.tsx';
import { playSound } from './ui/sounds.ts';
import { useCompanion } from './ui/useCompanion.ts';

declare global {
  interface Window {
    /** For the Playwright tests and screenshots: the running game and session. */
    __demo?: { game: Game; session: () => DemoSession | undefined };
  }
}

type Screen = 'start' | 'playing' | 'won';

const LANG_KEY = 'game-learning:demo-language';
const SOUND_VOLUME = 0.6;

function initialLanguage(): Lang {
  const fromUrl = new URLSearchParams(location.search).get('lang');
  if (fromUrl === 'ar' || fromUrl === 'en') return fromUrl;
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'ar' || saved === 'en') return saved;
  } catch {
    // No storage: fall back to the browser's language.
  }
  return navigator.language.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

// "Use my own notes" (the AI part, with its schemas) is its own chunk, loaded when opened.
const OwnNotesPanel = lazy(() =>
  import('./own/OwnNotes.tsx').then((m) => ({ default: m.OwnNotesPanel })),
);

const noMessages = (_listener: (message: HubToClient) => void) => () => {};

export function App() {
  const game = useMemo(() => new Game(), []);
  const [lang, setLang] = useState<Lang>(initialLanguage);
  const [examplePack, setExamplePack] = useState<DemoPack | undefined>();
  // A pack made from the visitor's own notes, while they play it.
  const [ownPack, setOwnPack] = useState<DemoPack | undefined>();
  const pack = ownPack ?? examplePack;
  const [screen, setScreen] = useState<Screen>('start');
  const [card, setCard] = useState<Card | undefined>();
  const [hud, setHud] = useState<Hud>(() => game.hud());
  const [xp, setXp] = useState(0);
  const [rightThisRun, setRightThisRun] = useState(0);
  const [banner, setBanner] = useState<string | undefined>();
  /** Judge mode: wanted (button or ?tour=1), its current step, and how to stop it. */
  const [tourWanted, setTourWanted] = useState(
    () => new URLSearchParams(window.location.search).get('tour') === '1',
  );
  const [tourStep, setTourStep] = useState<TourStep | undefined>();
  const tourStop = useRef<(() => void) | undefined>(undefined);
  // Live voice (opt-in): on after the visitor agreed once; the agreement panel while asking.
  const [liveOn, setLiveOn] = useState(false);
  const [askLive, setAskLive] = useState(false);
  const liveOnRef = useRef(liveOn);
  liveOnRef.current = liveOn;
  const text = demoText(lang);
  const rtl = isRtl(lang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    document.title = `${text.title} · ${text.subtitle}`;
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // Not saved; the choice still applies now.
    }
  }, [lang, rtl, text]);

  // The pack for the chosen language (each one is its own small chunk).
  useEffect(() => {
    let cancelled = false;
    setExamplePack(undefined);
    loadPack(lang).then((loaded) => {
      if (!cancelled) setExamplePack(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [lang]);

  const runtime = useMemo(() => {
    if (!pack) return undefined;
    const store = new LocalStorageProgressStore(pack.id);
    // Tests may fix the order of questions (the engine shuffles them a little).
    const random = testRandom();
    return {
      store,
      session: new DemoSession({
        pack,
        store,
        target: game,
        ...(random ? { random } : {}),
      }),
    };
  }, [pack, game]);
  const session = runtime?.session;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    window.__demo = { game, session: () => sessionRef.current };
  }, [game]);

  // Engine → page: cards, rewards, sounds. The game pauses while a question or lesson is open.
  useEffect(() => {
    if (!runtime) return;
    const { session, store } = runtime;
    setXp(store.xp);
    const stop = session.subscribe((m) => {
      switch (m.type) {
        case 'state':
          setXp(m.xp);
          break;
        case 'challenge': {
          game.setPaused(true);
          // With live voice the companion reads the question; the recorded voice stays quiet.
          const { audioUrl: _recorded, ...silent } = m;
          setCard({ kind: 'challenge', challenge: liveOnRef.current ? silent : m });
          break;
        }
        case 'lesson':
          game.setPaused(true);
          setCard({ kind: 'lesson', lesson: m });
          break;
        case 'hint':
          setCard((c) =>
            c?.kind === 'challenge' && c.challenge.id === m.challengeId ? { ...c, hint: m } : c,
          );
          break;
        case 'feedback':
          playSound(m.correct ? 'correct' : 'wrong', SOUND_VOLUME);
          if (m.correct) setRightThisRun((n) => n + 1);
          setCard((c) =>
            c?.kind === 'challenge' && c.challenge.id === m.challengeId
              ? { kind: 'feedback', challenge: c.challenge, feedback: m, rewards: [] }
              : c,
          );
          break;
        case 'reward':
          setCard((c) =>
            c?.kind === 'feedback' && c.challenge.id === m.challengeId
              ? { ...c, rewards: [...c.rewards, m] }
              : c,
          );
          break;
      }
    });
    return () => {
      stop();
      session.stop();
      setCard(undefined);
      game.setPaused(false);
    };
  }, [runtime, game]);

  // The game "connects" when play starts: the companion drops in.
  const playing = screen !== 'start';
  useEffect(() => {
    if (playing && session) session.start();
  }, [playing, session]);

  // Game → engine: deaths, bench rests and doors become learning moments.
  useEffect(
    () =>
      game.on((event) => {
        const current = sessionRef.current;
        if (event.type === 'died') current?.died();
        if (event.type === 'rested') current?.rested();
        if (event.type === 'loading') {
          const name = demoText(lang).section[event.section] ?? '';
          setBanner(name);
          setTimeout(() => setBanner(undefined), 1_400);
          // The fact arrives as the new area fades in.
          setTimeout(() => sessionRef.current?.loading(), 700);
        }
        if (event.type === 'won') {
          playSound('reward', SOUND_VOLUME);
          setTimeout(() => setScreen('won'), 900);
        }
      }),
    [game, lang],
  );

  const closeCard = useCallback(() => {
    setCard(undefined);
    game.setPaused(false);
  }, [game]);

  // Judge mode: the tour drives the real game and engine (see tour.ts).
  useEffect(() => {
    if (!tourWanted || !session) return;
    if (screen === 'start' && examplePack) {
      setOwnPack(undefined);
      game.reset();
      game.setPaused(false);
      setRightThisRun(0);
      setScreen('playing');
      return;
    }
    if (screen !== 'playing' || tourStop.current) return;
    const { level } = game;
    const tour = runTour({
      subscribe: session.subscribe,
      kill: () => game.kill(),
      goToBench: () => {
        const bench = level.benches[0];
        if (bench) game.teleport(bench.col);
      },
      goThroughDoor: () => {
        const door = level.doors[0];
        if (door) game.teleport(door.col + 1);
      },
      answerFor: (challenge, right) => session.answerFor(challenge, right),
      answer: (id, answer) => session.answer(id, answer),
      lessonDone: (id) => session.lessonDone(id),
      closeCard,
      onStep: setTourStep,
    });
    tourStop.current = tour.stop;
    void tour.done.finally(() => {
      if (tourStop.current === tour.stop) tourStop.current = undefined;
    });
  }, [tourWanted, session, screen, examplePack, game, closeCard]);
  useEffect(() => () => tourStop.current?.(), []);

  const actions = useMemo<CardActions>(
    () => ({
      answer: (id, answer, sure) => sessionRef.current?.answer(id, answer, sure),
      hint: (id) => sessionRef.current?.hint(id),
      lessonDone: (id) => sessionRef.current?.lessonDone(id),
      dismiss: (id) => sessionRef.current?.dismiss(id),
      close: closeCard,
    }),
    [closeCard],
  );

  // Answering a lesson's "Continue" opens its question in the same tick: keep the game paused.
  useEffect(() => {
    if (card) game.setPaused(true);
  }, [card, game]);

  const live = useDemoLive(session, pack, liveOn && playing);
  // Hands-free with live voice: the answer card closes by itself once the companion has said it.
  useEffect(() => {
    if (!liveOn || card?.kind !== 'feedback' || live.view.phase === 'talking') return;
    const timer = setTimeout(closeCard, 4_000);
    return () => clearTimeout(timer);
  }, [liveOn, card, live.view.phase, closeCard]);
  const agreeLive = () => {
    try {
      localStorage.setItem(LIVE_AGREED_KEY, '1');
    } catch {
      // asked again next visit
    }
    setAskLive(false);
    setLiveOn(true);
    // The click is the user gesture browsers want before audio: open a session now.
    setTimeout(() => live.talk(), 0);
  };
  const askForLive = () => {
    let agreed = false;
    try {
      agreed = localStorage.getItem(LIVE_AGREED_KEY) === '1';
    } catch {
      // ask
    }
    if (agreed) {
      setLiveOn(true);
      setTimeout(() => live.talk(), 0);
    } else {
      game.setPaused(true);
      setAskLive(true);
    }
  };

  const reduceMotion = useMemo(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    [],
  );
  const buddy = useCompanion(session?.subscribe ?? noMessages, {
    enabled: playing,
    reduceMotion,
    questionOnScreen: card !== undefined,
    language: pack?.language ?? lang,
  });

  const start = () => {
    game.reset();
    game.setPaused(false);
    setRightThisRun(0);
    setScreen('playing');
  };
  const playExample = () => {
    setOwnPack(undefined);
    start();
  };
  const startTour = () => {
    setTourWanted(true);
    playExample();
  };
  const stopTour = useCallback(() => {
    tourStop.current?.();
    tourStop.current = undefined;
    setTourWanted(false);
    setTourStep(undefined);
  }, []);
  const playOwn = (raw: RawPack) => {
    setOwnPack(toDemoPack(raw, 'own'));
    start();
  };

  const touch = useTouch();

  return (
    <div className={`page${touch ? ' touch' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" aria-hidden />
          <span className="brand-title">{text.title}</span>
          <span className="brand-sub">{text.subtitle}</span>
        </div>
        <div className="topbar-pack">
          {pack ? (
            <>
              <BookOpen size="1em" aria-hidden className="icon" /> {text.studying}:{' '}
              <strong>{pack.title}</strong>
            </>
          ) : (
            text.loadingPack
          )}
        </div>
        <fieldset className="lang-switch" aria-label={text.language}>
          {(['ar', 'en'] as const).map((l) => (
            <button
              key={l}
              type="button"
              lang={l}
              className={l === lang ? 'active' : ''}
              aria-pressed={l === lang}
              onClick={() => setLang(l)}
            >
              {l === 'ar' ? 'العربية' : 'English'}
            </button>
          ))}
        </fieldset>
        <a className="icon-link" href={LINKS.repo} target="_blank" rel="noreferrer">
          <CodeXml size="1.1em" aria-hidden /> <span>GitHub</span>
        </a>
      </header>

      <main className="stage-wrap">
        <div className="stage" data-screen={screen}>
          <GameCanvas game={game} onHud={setHud} />

          {playing && (
            <div className="hud" data-testid="hud">
              <span className="hud-hearts" data-testid="hearts" data-hearts={hud.hearts}>
                {Array.from({ length: Math.max(MAX_HEARTS, hud.hearts) }, (_, i) => (
                  <Heart
                    // biome-ignore lint/suspicious/noArrayIndexKey: hearts are positional
                    key={i}
                    size="1.1em"
                    aria-hidden
                    className={i < hud.hearts ? 'heart full' : 'heart empty'}
                  />
                ))}
              </span>
              <span className="hud-item" data-testid="coins">
                <span className="coin-icon" aria-hidden /> {hud.coins}
              </span>
              <span className="hud-item">
                <Star size="1em" aria-hidden className="icon xp" /> {xp}
              </span>
              {hud.shield > 0 && (
                <span className="hud-item shield" data-testid="shield">
                  <Shield size="1em" aria-hidden className="icon" /> {hud.shield}
                </span>
              )}
            </div>
          )}

          {playing && (
            <div className="live-corner">
              <LiveButton
                lang={lang}
                on={liveOn}
                view={live.view}
                onAsk={askForLive}
                onTalk={live.talk}
                onOff={() => setLiveOn(false)}
              />
            </div>
          )}
          {playing && liveOn && <LiveCaption lang={lang} view={live.view} rtl={rtl} />}
          {askLive && (
            <LiveConsent
              lang={lang}
              onAgree={agreeLive}
              onCancel={() => {
                setAskLive(false);
                if (!card) game.setPaused(false);
              }}
            />
          )}

          {playing && hud.atBench && !hud.sitting && !card && (
            <div className="sit-hint">
              <ArrowDown size="1em" aria-hidden className="icon" /> {text.sit}
            </div>
          )}

          {banner !== undefined && (
            <div className="area-banner" dir={rtl ? 'rtl' : 'ltr'}>
              <small>{text.loading}</small>
              <strong>{banner}</strong>
            </div>
          )}

          {buddy.visible && (
            <Companion
              mood={liveOn && live.view.phase === 'talking' ? 'talking' : buddy.mood}
              costume="general"
              entrance={buddy.entrance}
              line={buddy.line}
              intro={buddy.intro}
              rtl={isRtl(buddy.language)}
            />
          )}

          {tourStep === 'end' && (
            <div className="panel-wrap">
              <div className="panel won enter" data-testid="tour-end" dir={rtl ? 'rtl' : 'ltr'}>
                <Clapperboard size="2em" aria-hidden className="icon big-icon" />
                <h2>{text.tour.endTitle}</h2>
                <p>{text.tour.steps.end}</p>
                <p>{text.tour.endText}</p>
                <div className="panel-actions">
                  <button
                    type="button"
                    className="play"
                    onClick={() => {
                      stopTour();
                      start();
                    }}
                  >
                    <Play size="1em" aria-hidden className="icon" /> {text.tour.playYourself}
                  </button>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      stopTour();
                      setScreen('start');
                    }}
                  >
                    <WandSparkles size="1em" aria-hidden className="icon" /> {text.own.open}
                  </button>
                  <Links lang={lang} />
                </div>
              </div>
            </div>
          )}

          {screen === 'start' && (
            <StartScreen
              lang={lang}
              ready={examplePack !== undefined}
              onPlay={playExample}
              onPlayOwn={playOwn}
              onTour={startTour}
            />
          )}
          {screen === 'won' && (
            <div className="panel-wrap">
              <div className="panel won enter" data-testid="won">
                <Sparkles size="2em" aria-hidden className="icon big-icon" />
                <h2>{text.wonTitle}</h2>
                <p>{text.wonText}</p>
                <div className="stats">
                  <span>
                    <span className="coin-icon" aria-hidden /> {hud.coins} {text.coins}
                  </span>
                  <span>
                    <Star size="1em" aria-hidden className="icon xp" /> {xp} {t(lang, 'xp')}
                  </span>
                  <span>
                    <Lightbulb size="1em" aria-hidden className="icon" /> {text.right}:{' '}
                    {rightThisRun}
                  </span>
                </div>
                <div className="panel-actions">
                  <button type="button" className="play" onClick={start}>
                    <RotateCcw size="1em" aria-hidden className="icon" /> {text.again}
                  </button>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setScreen('start')}
                    data-testid="menu"
                  >
                    <House size="1em" aria-hidden className="icon" /> {text.menu}
                  </button>
                  <Links lang={lang} />
                </div>
              </div>
            </div>
          )}
        </div>
        {touch && playing && <TouchPad game={game} sitLabel={text.sit} />}
        {!touch && (
          <p className="controls-line">
            {text.controls.map((control) => (
              <span key={control.label} className="control">
                {control.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}{' '}
                {control.label}
              </span>
            ))}
          </p>
        )}
      </main>

      {card && (
        <div className="card-layer" dir={isRtl(cardLanguage(card)) ? 'rtl' : 'ltr'}>
          <CardView card={card} actions={actions} />
        </div>
      )}
      {tourStep && tourStep !== 'end' && (
        <div className="tour-caption" dir={rtl ? 'rtl' : 'ltr'} data-testid="tour-caption">
          {tourStep !== 'intro' && (
            <small>
              {text.tour.step
                .replace('{n}', String(TOUR_STEPS.indexOf(tourStep)))
                .replace('{total}', String(TOUR_STEPS.length - 2))}
            </small>
          )}
          <strong>{text.tour.steps[tourStep]}</strong>
          <button type="button" className="link-button" onClick={stopTour}>
            <Square size="0.9em" aria-hidden className="icon" /> {text.tour.stop}
          </button>
        </div>
      )}
      <KeyboardInput game={game} enabled={playing && !card} />
    </div>
  );
}

function cardLanguage(card: Card): string {
  return card.kind === 'lesson' ? card.lesson.language : card.challenge.language;
}

function StartScreen(props: {
  lang: Lang;
  ready: boolean;
  onPlay: () => void;
  onPlayOwn: (pack: RawPack) => void;
  onTour: () => void;
}) {
  const text = demoText(props.lang);
  const [view, setView] = useState<'menu' | 'notes'>('menu');
  // The last pack made from the visitor's notes (kept in this browser), read again each time.
  const [saved, setSaved] = useState<RawPack | undefined>();
  useEffect(() => {
    if (view !== 'menu') return;
    let cancelled = false;
    import('./own/saved.ts').then(({ loadPack: loadOwnPack }) => {
      if (!cancelled) setSaved(loadOwnPack());
    });
    return () => {
      cancelled = true;
    };
  }, [view]);
  const icons = [Heart, BookOpen, Lightbulb];
  if (view === 'notes') {
    return (
      <div className="panel-wrap">
        <Suspense fallback={<div className="panel own">{text.loading}</div>}>
          <OwnNotesPanel
            lang={props.lang}
            onBack={() => setView('menu')}
            onPlay={props.onPlayOwn}
          />
        </Suspense>
      </div>
    );
  }
  return (
    <div className="panel-wrap">
      <div className="panel start enter" data-testid="start">
        <h1>{text.title}</h1>
        <p className="tagline">{text.tagline}</p>
        <ul className="moments">
          {text.moments.map((moment, i) => {
            const Icon = icons[i] ?? Star;
            return (
              <li key={moment}>
                <Icon size="1.1em" aria-hidden className="icon" /> {moment}
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          className="play"
          onClick={props.onPlay}
          disabled={!props.ready}
          data-testid="play"
        >
          <Play size="1em" aria-hidden className="icon" />{' '}
          {props.ready ? text.play : text.loadingPack}
        </button>
        <button
          type="button"
          className="own-open tour-open"
          onClick={props.onTour}
          disabled={!props.ready}
          data-testid="tour-open"
        >
          <Clapperboard size="1.4em" aria-hidden className="icon" />
          <span>
            <strong>{text.tour.open}</strong>
            <small>{text.tour.openSub}</small>
          </span>
        </button>
        <div className="own-choices">
          <span className="own-or">{text.own.or}</span>
          <button
            type="button"
            className="own-open"
            onClick={() => setView('notes')}
            data-testid="own-open"
          >
            <WandSparkles size="1.4em" aria-hidden className="icon" />
            <span>
              <strong>{text.own.open}</strong>
              <small>{text.own.openSub}</small>
            </span>
          </button>
          {saved && (
            <button
              type="button"
              className="link-button"
              onClick={() => props.onPlayOwn(saved)}
              data-testid="own-last"
            >
              <RotateCcw size="1em" aria-hidden className="icon" /> {text.own.playLast}:{' '}
              <bdi>{saved.manifest.title}</bdi>
            </button>
          )}
        </div>
        <p className="sample">{text.sample}</p>
        <Links lang={props.lang} />
      </div>
    </div>
  );
}

function Links({ lang }: { lang: Lang }) {
  const text = demoText(lang);
  return (
    <div className="links">
      <a href={LINKS.repo} target="_blank" rel="noreferrer">
        <CodeXml size="1em" aria-hidden className="icon" /> {text.github}
      </a>
      <a href={LINKS.release} target="_blank" rel="noreferrer">
        <Download size="1em" aria-hidden className="icon" /> {text.download}
      </a>
    </div>
  );
}

/** The canvas: sized to its box (sharp on high-DPI screens), redrawn every frame. */
function GameCanvas({ game, onHud }: { game: Game; onHud: (hud: Hud) => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    let frame = 0;
    let last = performance.now();
    let lastHud = '';
    const loop = (now: number) => {
      const seconds = Math.min((now - last) / 1000, 0.1);
      last = now;
      game.update(seconds);
      const ratio = window.devicePixelRatio || 1;
      const width = Math.round(element.clientWidth * ratio);
      const height = Math.round(element.clientHeight * ratio);
      if (element.width !== width || element.height !== height) {
        element.width = width;
        element.height = height;
      }
      render(ctx, game, width / VIEW_W);
      const hud = game.hud();
      const key = JSON.stringify(hud);
      if (key !== lastHud) {
        lastHud = key;
        onHud(hud);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [game, onHud]);
  return (
    <canvas
      ref={canvas}
      className="game-canvas"
      width={VIEW_W}
      height={VIEW_H}
      aria-label="game"
      data-testid="canvas"
    />
  );
}

const KEYS: Record<string, 'left' | 'right' | 'jump' | 'down'> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'jump',
  KeyW: 'jump',
  Space: 'jump',
  ArrowDown: 'down',
  KeyS: 'down',
};

/** Arrow keys / WASD / Space → the game's input. */
function KeyboardInput({ game, enabled }: { game: Game; enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;
    const held = new Set<string>();
    const push = () =>
      game.setInput({
        left: held.has('left'),
        right: held.has('right'),
        jump: held.has('jump'),
        down: held.has('down'),
      });
    const down = (e: KeyboardEvent) => {
      const action = KEYS[e.code];
      if (!action || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      held.add(action);
      push();
    };
    const up = (e: KeyboardEvent) => {
      const action = KEYS[e.code];
      if (!action) return;
      held.delete(action);
      push();
    };
    const blur = () => {
      held.clear();
      push();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [game, enabled]);
  return null;
}

/** Touch screens get on-screen buttons (shown once a touch is seen or the pointer is coarse). */
function useTouch(): boolean {
  const [touch, setTouch] = useState(
    () => window.matchMedia?.('(pointer: coarse)').matches ?? false,
  );
  useEffect(() => {
    const seen = () => setTouch(true);
    window.addEventListener('touchstart', seen, { once: true, passive: true });
    return () => window.removeEventListener('touchstart', seen);
  }, []);
  return touch;
}

function TouchPad({ game, sitLabel }: { game: Game; sitLabel: string }) {
  const held = useRef(new Set<string>());
  const push = () =>
    game.setInput({
      left: held.current.has('left'),
      right: held.current.has('right'),
      jump: held.current.has('jump'),
      down: held.current.has('down'),
    });
  const button = (action: string, label: string, Icon: typeof ArrowLeft) => (
    <button
      type="button"
      className={`pad pad-${action}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current.add(action);
        push();
      }}
      onPointerUp={() => {
        held.current.delete(action);
        push();
      }}
      onPointerCancel={() => {
        held.current.delete(action);
        push();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon size="1.6em" aria-hidden />
    </button>
  );
  return (
    <div className="touchpad" dir="ltr">
      <div className="pad-group">
        {button('left', '←', ArrowLeft)}
        {button('right', '→', ArrowRight)}
      </div>
      <div className="pad-group">
        {button('down', sitLabel, ArrowDown)}
        {button('jump', '↑', ArrowUp)}
      </div>
    </div>
  );
}

/** A fixed random set by tests before the page loads (window.__demoRandom); undefined otherwise. */
function testRandom(): (() => number) | undefined {
  return (window as { __demoRandom?: () => number }).__demoRandom;
}
