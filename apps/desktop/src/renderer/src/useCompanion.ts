import { format, messages } from '@game-learning/locales';
import type { HubToClient } from '@game-learning/protocol';
import { useEffect, useRef, useState } from 'react';
import type { Costume, Entrance, Mood } from './Companion.tsx';
import { reasonText } from './i18n.ts';

/** How long a line stays in the bubble. */
const LINE_MS = 5_000;
/** How long the companion thinks along while a question is up. */
const THINK_MS = 30_000;
/** Entrance steps (ms): drop in, fall into darkness, come back in costume. */
const DROP_MS = 1_300;
const DARK_MS = 1_100;
const REVEAL_MS = 900;
/** A fact in the bubble: as long as the overlay's fact banner, more for long facts. */
const FACT_MS = 8_000;
const FACT_MAX_MS = 20_000;
const READ_MS_PER_CHAR = 70;
/** Game mode (the game shows the fact): only "Did you know?", briefly. */
const FACT_INTRO_MS = 3_000;
/** After a wrong answer: the comforting line first, then the memory tip. */
const TIP_DELAY_MS = 2_500;

/** Costume for a connected game (by integration id); more games get theirs later. */
function costumeFor(integrationIds: string[]): Costume {
  return integrationIds.includes('hollow-knight') ? 'hollow-knight' : 'general';
}

const pick = (lines: readonly string[]) => lines[Math.floor(Math.random() * lines.length)] ?? '';

export interface CompanionView {
  visible: boolean;
  mood: Mood;
  costume: Costume;
  entrance: Entrance;
  line: string | undefined;
  /** A short title above the line, e.g. "Did you know?" when the companion tells a fact. */
  intro: string | undefined;
  /** The fact the companion is telling in its bubble (the overlay then hides its fact banner). */
  factId: string | undefined;
  language: string;
}

/** How long a fact stays in the bubble: reading time, never shorter than the banner. */
export function factMs(text: string): number {
  return Math.min(FACT_MAX_MS, Math.max(FACT_MS, text.length * READ_MS_PER_CHAR));
}

/**
 * What the companion does (issues #91, #92): it listens to the same hub messages as the
 * overlay and reacts. It appears when a save loads (drops in and changes into the game's
 * costume), thinks while a question is up, cheers or comforts after the answer, celebrates
 * streaks and rewards, and tells "did you know" facts (in game mode, where the game shows the
 * fact itself, it only says the intro; a question always wins over a fact). All lines come from
 * the locale files: offline, nothing is sent anywhere.
 */
export function useCompanion(
  onMessage: (listener: (message: HubToClient) => void) => () => void,
  options: {
    enabled: boolean;
    inGame: boolean;
    reduceMotion: boolean;
    questionOnScreen: boolean;
    /** Live voice: its voice is playing, so it shows the talking mood (mouth moving). */
    speaking?: boolean;
  },
): CompanionView {
  const [view, setView] = useState<CompanionView>({
    visible: false,
    mood: 'idle',
    costume: 'general',
    entrance: 'none',
    line: undefined,
    intro: undefined,
    factId: undefined,
    language: 'ar',
  });
  const playing = useRef(false);
  /**
   * A playing game draws the companion itself (state.games[].drawsCompanion, e.g. the Hollow
   * Knight mod): with "companion in the game" on, the overlay hides its own, so there is one.
   */
  const [gameDraws, setGameDraws] = useState(false);
  const visible = useRef(false);
  const shown = view.visible && options.enabled && !(options.inGame && gameDraws);
  visible.current = shown;
  /** The game draws questions and facts itself (state.games[].showsChallenges). */
  const gameShows = useRef(false);
  /**
   * A question (or its feedback) is on: the companion's question reactions win over facts. In
   * overlay mode the overlay knows (its card); in game mode, until the question line is over.
   */
  const askingUntil = useRef(0);
  /** A fact is being told until then (the greeting waits its turn). */
  const factUntil = useRef(0);
  const cardOnScreen = useRef(options.questionOnScreen);
  cardOnScreen.current = options.questionOnScreen;
  const streak = useRef(0);
  const language = useRef('ar');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const lineTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The memory tip waiting to be said after the comforting line. */
  const tipTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reduceMotion = useRef(options.reduceMotion);
  reduceMotion.current = options.reduceMotion;

  useEffect(() => {
    const later = (ms: number, step: () => void) => timers.current.push(setTimeout(step, ms));
    const text = () => messages(language.current).companion;

    /** Shows a mood and a line; the line goes away after a while, the mood calms down. */
    const say = (
      mood: Mood,
      line?: string,
      keepMs = LINE_MS,
      { intro, factId }: { intro?: string; factId?: string } = {},
    ) => {
      clearTimeout(lineTimer.current);
      setView((v) => ({ ...v, mood, line, intro, factId, language: language.current }));
      lineTimer.current = setTimeout(() => {
        setView((v) => ({
          ...v,
          mood: 'idle',
          line: undefined,
          intro: undefined,
          factId: undefined,
        }));
      }, keepMs);
    };

    const enter = (costume: Costume) => {
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
      // A fact that came while it dropped in (games load right after the save) is not cut off.
      const greet = () => Date.now() >= factUntil.current && say('happy', pick(text().greet));
      if (reduceMotion.current) {
        setView((v) => ({ ...v, visible: true, costume, entrance: 'none' }));
        greet();
        return;
      }
      setView((v) => ({
        ...v,
        visible: true,
        costume: 'general',
        entrance: 'drop',
        line: undefined,
      }));
      if (costume === 'general') {
        later(DROP_MS, () => {
          setView((v) => ({ ...v, entrance: 'none' }));
          greet();
        });
        return;
      }
      later(DROP_MS, () => setView((v) => ({ ...v, entrance: 'dark' })));
      later(DROP_MS + DARK_MS, () => setView((v) => ({ ...v, costume, entrance: 'reveal' })));
      later(DROP_MS + DARK_MS + REVEAL_MS, () => {
        setView((v) => ({ ...v, entrance: 'none' }));
        greet();
      });
    };

    const stop = onMessage((m) => {
      if ('language' in m && typeof m.language === 'string') language.current = m.language;
      switch (m.type) {
        case 'state': {
          const ids = m.games.filter((g) => g.playing !== false).map((g) => g.integrationId);
          const nowPlaying = ids.length > 0;
          if (nowPlaying && !playing.current) enter(costumeFor(ids));
          if (!nowPlaying && playing.current)
            setView((v) => ({ ...v, visible: false, line: undefined, factId: undefined }));
          playing.current = nowPlaying;
          gameShows.current = m.games.some((g) => g.showsChallenges === true);
          setGameDraws(m.games.some((g) => g.playing !== false && g.drawsCompanion === true));
          // Every third right answer in a row: a celebration.
          if (m.streak > streak.current && m.streak >= 3 && m.streak % 3 === 0) {
            say('cheering', format(text().streak, { n: m.streak }));
          }
          streak.current = m.streak;
          break;
        }
        case 'challenge':
          clearTimeout(tipTimer.current);
          askingUntil.current = Date.now() + THINK_MS;
          say('thinking', reasonText(m.language, m.reason), THINK_MS);
          break;
        case 'feedback': {
          clearTimeout(tipTimer.current);
          askingUntil.current = Date.now() + LINE_MS;
          if (m.correct) say('happy', pick(text().correct));
          else say('sad', pick(m.timedOut ? text().timeUp : text().wrong));
          // A memory tip comes a moment later, so the comfort is heard first.
          const tip = m.correct ? undefined : m.tip;
          if (tip) {
            const ms = factMs(tip);
            askingUntil.current = Date.now() + TIP_DELAY_MS + ms;
            tipTimer.current = setTimeout(() => {
              say('talking', tip, ms, { intro: text().tipIntro });
            }, TIP_DELAY_MS);
          }
          break;
        }
        case 'fact':
          // Never over a question; and only when the companion is on screen (else the banner).
          if (!visible.current) break;
          if (gameShows.current ? Date.now() < askingUntil.current : cardOnScreen.current) break;
          if (gameShows.current) {
            factUntil.current = Date.now() + FACT_INTRO_MS;
            say('talking', text().factIntro, FACT_INTRO_MS);
          } else {
            factUntil.current = Date.now() + factMs(m.text);
            say('talking', m.text, factMs(m.text), { intro: text().factIntro, factId: m.id });
          }
          break;
        case 'reward':
          if (m.status === 'applied') {
            const name =
              (messages(language.current).overlay as Record<string, string>)[m.name] ?? m.name;
            say('cheering', format(text().reward, { amount: m.amount, name }));
          }
          break;
        case 'hint':
          say('talking', pick(text().hint));
          break;
        case 'lesson':
          say('talking', pick(text().lesson));
          break;
        case 'break':
          if (m.state === 'started') say('talking', pick(text().breakStart));
          break;
        case 'notice':
          // "Later" pressed again and again: the hub asks less for a while.
          if (m.kind === 'back-off') say('talking', text().backOff);
          break;
      }
    });
    return () => {
      stop();
      for (const t of timers.current) clearTimeout(t);
      clearTimeout(lineTimer.current);
      clearTimeout(tipTimer.current);
    };
  }, [onMessage]);

  return { ...view, visible: shown, ...(options.speaking ? { mood: 'talking' as const } : {}) };
}
