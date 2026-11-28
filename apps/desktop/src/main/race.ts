import {
  type Hub,
  joinTarget,
  RaceSession,
  RaceSetupError,
  raceRulesFromSettings,
  resolveRaceRulesFor,
  type Settings,
} from '@game-learning/hub';
import { CardKind } from '@game-learning/protocol/race';
import { type BrowserWindow, clipboard, globalShortcut } from 'electron';
import { IPC, type RaceOverlay } from '../shared/bridge.ts';
import type { RaceAction, RaceHome } from '../shared/home-bridge.ts';

/**
 * Study race in the app (docs/STUDY-RACE.md): the main window hosts or joins a race, the
 * overlay shows the hand, the race bar, the feed and the end screen. Cards are played with
 * Ctrl+Alt+1..3 (registered only while racing, so they never take keys from other apps).
 */
export interface RaceAppOptions {
  hub: Hub;
  overlay: BrowserWindow;
  language: string;
  settings: () => Settings;
  playerName: () => string;
  log: (message: string) => void;
  /** Something changed: refresh the main window. */
  changed: () => void;
}

const KEYS = ['1', '2', '3'].map((n) => `CommandOrControl+Alt+${n}`);

/** Tests only (GL_RACE_CARDS=darkness,ward): which cards a hosted race deals. */
function testDeck(): { cards?: CardKind[] } {
  const cards = (process.env.GL_RACE_CARDS ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter((c): c is CardKind => (CardKind.options as string[]).includes(c));
  return cards.length ? { cards } : {};
}

export function setUpRace(options: RaceAppOptions) {
  let session: RaceSession | undefined;
  let error: string | undefined;
  let pendingLink: string | undefined;
  let keysOn = false;
  let unwatch = () => {};
  options.overlay.webContents.on('did-finish-load', () => toOverlay());

  const toOverlay = () => {
    if (options.overlay.isDestroyed()) return;
    const message: RaceOverlay | null = session
      ? { view: session.view, language: options.language }
      : null;
    options.overlay.webContents.send(IPC.race, message);
  };

  const setKeys = (on: boolean) => {
    if (on === keysOn) return;
    keysOn = on;
    KEYS.forEach((key, i) => {
      if (on) {
        try {
          globalShortcut.register(key, () => {
            if (!options.overlay.isDestroyed())
              options.overlay.webContents.send(IPC.raceKey, i + 1);
          });
        } catch {
          options.log(`race: could not register ${key}`);
        }
      } else if (globalShortcut.isRegistered(key)) {
        globalShortcut.unregister(key);
      }
    });
  };

  const refresh = () => {
    const view = session?.view;
    setKeys(view?.phase === 'racing' || (view?.phase === 'ended' && view.ended !== undefined));
    toOverlay();
    options.changed();
  };

  const begin = (next: RaceSession) => {
    unwatch();
    session = next;
    error = undefined;
    unwatch = next.client.onChange(refresh);
    options.log(`race: ${next.info.mode} room ${next.info.code}`);
    refresh();
  };

  const sessionOptions = () => {
    const settings = options.settings();
    return {
      hub: options.hub,
      name: settings.raceName.trim() || options.playerName(),
      rules: { ...raceRulesFromSettings(settings), ...testDeck() },
      language: options.language,
      log: options.log,
      lanPort: settings.raceLanPort,
      allowAny: settings.raceLanAllowAny,
      relayUrl: settings.raceRelayUrl,
    };
  };

  async function leave() {
    unwatch();
    unwatch = () => {};
    const old = session;
    session = undefined;
    await old?.leave().catch((e) => options.log(`race: leaving failed: ${String(e)}`));
    refresh();
  }

  async function act(action: RaceAction, value?: string): Promise<void> {
    const settings = options.settings();
    if (!settings.joinRacesAllowed && action !== 'raceLeave' && action !== 'raceCopy') {
      error = 'not-allowed';
      return refresh();
    }
    try {
      switch (action) {
        case 'raceHostLan':
          await leave();
          return begin(await RaceSession.hostLan(sessionOptions()));
        case 'raceHostOnline':
          await leave();
          return begin(await RaceSession.hostOnline(sessionOptions()));
        case 'raceJoin': {
          const input = JSON.parse(value ?? '{}') as {
            code?: string;
            address?: string;
            link?: string;
          };
          const target = joinTarget(
            {
              ...(typeof input.code === 'string' ? { code: input.code } : {}),
              ...(typeof input.address === 'string' ? { address: input.address } : {}),
              ...(typeof input.link === 'string' ? { link: input.link } : {}),
            },
            settings.raceRelayUrl,
          );
          if ('error' in target) {
            error = target.error;
            return refresh();
          }
          await leave();
          pendingLink = undefined;
          return begin(RaceSession.join(sessionOptions(), target));
        }
        case 'raceReady':
          return session?.client.ready(value === '1');
        case 'raceStart':
          return session?.client.start();
        case 'raceLeave':
          return leave();
        case 'raceCopy':
          if (value) clipboard.writeText(value.slice(0, 300));
          return;
        case 'raceClearError':
          error = undefined;
          return refresh();
      }
    } catch (e) {
      error = e instanceof RaceSetupError ? e.code : 'generic';
      options.log(`race: ${action} failed: ${String(e)}`);
      refresh();
    }
  }

  function status(): RaceHome {
    const settings = options.settings();
    return {
      allowed: settings.joinRacesAllowed,
      relay: settings.raceRelayUrl.trim() !== '',
      name: settings.raceName.trim() || options.playerName(),
      rules: resolveRaceRulesFor(settings),
      ...(error ? { error } : {}),
      ...(pendingLink ? { pendingLink } : {}),
      ...(session ? { session: { info: session.info, view: session.view } } : {}),
    };
  }

  return {
    status,
    act,
    /** A glrace:// link opened the app: the main window offers to join it. */
    offerLink(link: string) {
      pendingLink = link.slice(0, 200);
      refresh();
    },
    /** The overlay played a card. */
    play(card: string, target?: string) {
      session?.client.play(card, target);
    },
    stop: leave,
  };
}
