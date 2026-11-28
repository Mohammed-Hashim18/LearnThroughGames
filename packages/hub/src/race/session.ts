import {
  BoostKinds,
  normalizeRaceCode,
  RaceCode,
  type RaceRules,
  type RaceRulesPatch,
  resolveRaceRules,
  SabotageKinds,
} from '@game-learning/protocol/race';
import type { Hub } from '../server.ts';
import type { Settings } from '../settings.ts';
import { RaceClient, type RaceSocketFactory, type RaceView } from './client.ts';
import { RaceLanHost } from './lan-host.ts';
import { type JoinTarget, raceAddresses, raceLink, relaySocketBase, roomSocketUrl } from './net.ts';

/** The room rules a host picks, from their settings (ADR 0008: every number is a setting). */
export function raceRulesFromSettings(settings: Settings): RaceRulesPatch {
  return {
    goal: settings.raceGoal,
    timeLimitMinutes: settings.raceTimeLimitMinutes,
    handSize: settings.raceHandSize,
    cards: settings.raceSabotages ? [...BoostKinds, ...SabotageKinds] : [...BoostKinds],
    sabotageCooldownSeconds: settings.raceSabotageCooldownSeconds,
    targetCooldownSeconds: settings.raceTargetCooldownSeconds,
    defendEnabled: settings.raceDefend,
    defendSeconds: settings.raceDefendSeconds,
    catchUp: settings.raceCatchUp,
    askEverySeconds: settings.raceAskEverySeconds,
  };
}

export interface RaceSessionOptions {
  hub: Hub;
  name: string;
  /** The host's rules (ignored when joining: the room's rules win). */
  rules?: RaceRulesPatch;
  language?: string;
  log?: (message: string) => void;
  /** LAN hosting. */
  lanPort?: number;
  lanHost?: string;
  allowAny?: boolean;
  /** Card dealing in a LAN room hosted here (tests). */
  roomRandom?: () => number;
  /** Online hosting. */
  relayUrl?: string;
  /** Tests. */
  socket?: RaceSocketFactory;
  fetch?: typeof fetch;
  clientTickMs?: number;
}

export interface RaceSessionInfo {
  mode: 'lan' | 'online' | 'join';
  code: string;
  /** LAN host: the join link and the addresses friends can use. */
  link?: string;
  port?: number;
  addresses?: { address: string; vpn: boolean }[];
}

/** Why a race could not be set up (the UI explains each one). */
export class RaceSetupError extends Error {
  constructor(
    readonly code: 'no-relay' | 'relay-down' | 'port-busy' | 'not-allowed',
    message: string,
  ) {
    super(message);
  }
}

/** One race this player is in: the room link, and the LAN room when they host it. */
export class RaceSession {
  readonly client: RaceClient;
  readonly info: RaceSessionInfo;
  readonly #lan: RaceLanHost | undefined;

  private constructor(client: RaceClient, info: RaceSessionInfo, lan?: RaceLanHost) {
    this.client = client;
    this.info = info;
    this.#lan = lan;
  }

  get view(): RaceView {
    return this.client.view;
  }

  /** "Host on this network": a room in this hub, and this player joins it. */
  static async hostLan(options: RaceSessionOptions): Promise<RaceSession> {
    const lan = new RaceLanHost({
      ...(options.lanPort !== undefined ? { port: options.lanPort } : {}),
      ...(options.lanHost ? { host: options.lanHost } : {}),
      allowAny: options.allowAny === true,
      ...(options.roomRandom ? { random: options.roomRandom } : {}),
      ...(options.rules ? { rules: options.rules } : {}),
      ...(options.log ? { log: options.log } : {}),
    });
    try {
      await lan.start();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
        throw new RaceSetupError('port-busy', `Port ${options.lanPort} is busy`);
      }
      throw error;
    }
    const addresses = raceAddresses();
    const shown = addresses[0]?.address ?? '127.0.0.1';
    const client = RaceSession.#client(
      options,
      roomSocketUrl(`ws://127.0.0.1:${lan.port}`, lan.code),
      lan.code,
    );
    const session = new RaceSession(
      client,
      {
        mode: 'lan',
        code: lan.code,
        port: lan.port,
        link: raceLink(shown, lan.port, lan.code),
        addresses,
      },
      lan,
    );
    client.connect();
    return session;
  }

  /** "Host online": asks the relay for a room, then joins it. */
  static async hostOnline(options: RaceSessionOptions): Promise<RaceSession> {
    const relay = (options.relayUrl ?? '').trim().replace(/\/+$/, '');
    const base = relaySocketBase(relay);
    if (!base) throw new RaceSetupError('no-relay', 'No online relay address in the settings');
    let code: string;
    try {
      const response = await (options.fetch ?? fetch)(`${relay}/rooms`, {
        method: 'POST',
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as { code?: unknown };
      code = normalizeRaceCode(String(body.code ?? ''));
      if (!RaceCode.safeParse(code).success) throw new Error('bad room code from the relay');
    } catch (error) {
      throw new RaceSetupError('relay-down', `The online relay did not answer (${String(error)})`);
    }
    const client = RaceSession.#client(options, roomSocketUrl(base, code), code);
    client.connect();
    return new RaceSession(client, { mode: 'online', code });
  }

  /** Joins a friend's room (see joinTarget()). */
  static join(options: RaceSessionOptions, target: JoinTarget): RaceSession {
    const client = RaceSession.#client({ ...options, rules: {} }, target.url, target.code);
    client.connect();
    return new RaceSession(client, { mode: 'join', code: target.code });
  }

  static #client(options: RaceSessionOptions, url: string, code: string): RaceClient {
    return new RaceClient({
      hub: options.hub,
      url,
      code,
      name: options.name,
      ...(options.rules && Object.keys(options.rules).length ? { rules: options.rules } : {}),
      ...(options.language ? { language: options.language } : {}),
      ...(options.log ? { log: options.log } : {}),
      ...(options.socket ? { socket: options.socket } : {}),
      ...(options.clientTickMs !== undefined ? { tickMs: options.clientTickMs } : {}),
    });
  }

  /** Leaves the race; a LAN room hosted here closes too. */
  async leave(): Promise<void> {
    this.client.leave();
    await this.#lan?.stop();
  }
}

/** The full rules a host would use (defaults filled in), to show before a race. */
export function resolveRaceRulesFor(settings: Settings): RaceRules {
  return resolveRaceRules(raceRulesFromSettings(settings));
}
