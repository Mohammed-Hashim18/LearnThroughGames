import { randomUUID } from 'node:crypto';
import type { Outbound } from '@game-learning/core';
import { format, messages } from '@game-learning/locales';
import {
  CARD_EFFECTS,
  type Card,
  type CardKind,
  isSabotage,
  type PlayerToRoom,
  RACE_PROTOCOL,
  type RacePhase,
  type RacePlayerView,
  type RaceRules,
  type RaceRulesPatch,
  type RaceStanding,
  RoomToPlayer,
} from '@game-learning/protocol/race';
import WebSocket from 'ws';
import type { Hub } from '../server.ts';

/**
 * The hub's side of a Study race (docs/STUDY-RACE.md): connects to a room, tells it about the
 * player's right and wrong answers (the hub stays the judge), plays cards, asks a defend
 * question from the player's own pack when attacked, and turns applied cards into normal
 * `effect` messages for the game (reporting the game's `effect.result` back).
 */

/** The bits of a WebSocket the client uses (the `ws` package fits; tests pass a fake). */
export interface RaceSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: 'open', listener: () => void): unknown;
  on(event: 'message', listener: (data: unknown) => void): unknown;
  on(event: 'close', listener: (code?: number) => void): unknown;
  on(event: 'error', listener: (error: unknown) => void): unknown;
}
export type RaceSocketFactory = (url: string) => RaceSocket;

export interface RaceClientOptions {
  hub: Hub;
  /** ws://…/rooms/<CODE> */
  url: string;
  code: string;
  name: string;
  /** Rules to send with race.start when this player hosts. */
  rules?: RaceRulesPatch;
  /** UI language for messages shown in the game (message.show). */
  language?: string;
  socket?: RaceSocketFactory;
  log?: (message: string) => void;
  /** XP for a boost the game cannot apply. */
  fallbackXp?: number;
  /** Local clock (ms); default Date.now. */
  now?: () => number;
  /** Tick interval for race questions (ms); 0 = no timer (tests call tick()). Default 1000. */
  tickMs?: number;
  /** Reconnect delays in ms (default 1 s, 2 s, 4 s … 15 s). */
  retryMs?: (attempt: number) => number;
}

export interface RaceFeedItem {
  id: number;
  kind: 'played' | 'defended' | 'blocked' | 'applied' | 'fallback' | 'joined' | 'left';
  from?: string;
  to?: string;
  card?: CardKind;
  /** Names, already looked up. */
  fromName?: string;
  toName?: string;
  /** The event is about this player (they sent it or it targets them). */
  mine: boolean;
  at: number;
}

export interface RaceView {
  status: 'connecting' | 'connected' | 'reconnecting' | 'closed';
  error?: { code: string; message: string };
  code: string;
  me?: string;
  host: boolean;
  phase: RacePhase;
  rules?: RaceRules;
  players: RacePlayerView[];
  /** Local clock (ms) when the race ends on time. */
  endsAt?: number;
  /** Local clock (ms) when this player may send the next sabotage. */
  sabotageReadyAt?: number;
  hand: Card[];
  feed: RaceFeedItem[];
  defend?: { attackId: string; from: string; fromName: string; card: CardKind; endsAt: number };
  ended?: {
    winner?: string;
    winnerName?: string;
    reason?: string;
    standings: RaceStanding[];
    /** Questions this player got right / wrong during the race (prompts). */
    learned: string[];
    missed: { prompt: string; explanation: string }[];
  };
}

type RemovableKey = 'error' | 'me' | 'rules' | 'endsAt' | 'sabotageReadyAt' | 'defend' | 'ended';

const DEFEND_KINDS = ['multiple-choice', 'true-false'];

export class RaceClient {
  readonly #o: RaceClientOptions;
  readonly #log: (message: string) => void;
  readonly #now: () => number;
  readonly #listeners = new Set<(view: RaceView) => void>();
  #socket: RaceSocket | undefined;
  #token: string | undefined;
  #closedByUs = false;
  #attempt = 0;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #ticker: ReturnType<typeof setInterval> | undefined;
  #unobserve: () => void;
  #lastCaps = '';
  #lastBar = '';
  /** Room clock minus local clock. */
  #skew = 0;
  #feedId = 0;
  #lastQuestionAt = 0;
  /** challengeId → attackId, for defend questions on screen. */
  readonly #defends = new Map<string, string>();
  /** challengeId → prompt, for the end screen. */
  readonly #prompts = new Map<string, string>();
  /** game effect id → the room's attackId / boostId. */
  readonly #effects = new Map<
    string,
    { attackId?: string; boostId?: string; timer: ReturnType<typeof setTimeout> }
  >();
  #learned: string[] = [];
  #missed: { prompt: string; explanation: string }[] = [];
  #view: RaceView;

  constructor(options: RaceClientOptions) {
    this.#o = options;
    this.#log = options.log ?? (() => {});
    this.#now = options.now ?? Date.now;
    this.#view = {
      status: 'connecting',
      code: options.code,
      host: false,
      phase: 'lobby',
      players: [],
      hand: [],
      feed: [],
    };
    this.#unobserve = options.hub.observe({
      outbound: (item) => this.#onHubOutbound(item),
      effectResult: (result) => this.#onEffectResult(result.effectId, result.status),
    });
    const tickMs = options.tickMs ?? 1000;
    if (tickMs > 0) {
      this.#ticker = setInterval(() => this.tick(), tickMs);
      this.#ticker.unref?.();
    }
  }

  get view(): RaceView {
    return this.#view;
  }

  onChange(listener: (view: RaceView) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  connect(): void {
    this.#closedByUs = false;
    const factory: RaceSocketFactory =
      this.#o.socket ?? ((url) => new WebSocket(url, { handshakeTimeout: 8000 }));
    let socket: RaceSocket;
    try {
      socket = factory(this.#o.url);
    } catch (error) {
      this.#update({ status: 'closed', error: { code: 'unreachable', message: String(error) } });
      return;
    }
    this.#socket = socket;
    let opened = false;
    socket.on('open', () => {
      opened = true;
      this.#attempt = 0;
      this.#join();
    });
    socket.on('message', (data) => this.#onRoomMessage(data));
    socket.on('error', (error) => this.#log(`race: connection error: ${String(error)}`));
    socket.on('close', () => {
      if (this.#socket !== socket) return;
      this.#socket = undefined;
      if (this.#closedByUs) return;
      // Never got in: tell the player (wrong address, firewall, room gone).
      if (!opened && !this.#token) {
        this.#update({
          status: 'closed',
          error: this.#view.error ?? { code: 'unreachable', message: 'Cannot reach the room' },
        });
        return;
      }
      if (!this.#token || this.#view.error?.code === 'replaced') {
        this.#update({ status: 'closed' });
        return;
      }
      const delay = this.#o.retryMs?.(this.#attempt) ?? Math.min(15_000, 1000 * 2 ** this.#attempt);
      this.#attempt++;
      this.#update({ status: 'reconnecting' });
      this.#retry = setTimeout(() => this.connect(), delay);
      this.#retry.unref?.();
    });
  }

  ready(ready: boolean): void {
    this.#send({ type: 'race.ready', ready });
  }

  start(rules?: RaceRulesPatch): void {
    const patch = rules ?? this.#o.rules;
    this.#send({ type: 'race.start', ...(patch ? { rules: patch } : {}) });
  }

  /** Plays a card from the hand (by id, or by its 1-based slot). */
  play(card: string | number, target?: string): void {
    const id = typeof card === 'number' ? this.#view.hand[card - 1]?.id : card;
    if (!id) return;
    this.#send({ type: 'race.play', card: id, ...(target ? { target } : {}) });
  }

  /** Rivals still in the race (for the target picker). */
  rivals(): RacePlayerView[] {
    return this.#view.players.filter((p) => p.id !== this.#view.me && p.connected);
  }

  leave(): void {
    this.#send({ type: 'race.leave' });
    this.close();
  }

  close(): void {
    this.#closedByUs = true;
    clearTimeout(this.#retry);
    if (this.#ticker) clearInterval(this.#ticker);
    for (const pending of this.#effects.values()) clearTimeout(pending.timer);
    this.#effects.clear();
    this.#unobserve();
    this.#socket?.close(1000, 'left');
    this.#socket = undefined;
    this.#update({ status: 'closed' });
  }

  /** Time passes: a race question when none is on screen (rule askEverySeconds). */
  tick(): void {
    const rules = this.#view.rules;
    if (this.#view.phase !== 'racing' || !rules) return;
    const every = (rules.askEverySeconds ?? 45) * 1000;
    const engine = this.#o.hub.engine;
    if (every <= 0 || engine.busy || this.#view.defend) return;
    if (this.#now() - this.#lastQuestionAt < every) return;
    this.#lastQuestionAt = this.#now();
    this.#hubSend(engine.askNow('race'));
  }

  // ─── Room ───────────────────────────────────────────────────────────────────

  #game() {
    const game = this.#o.hub.engine.state().games[0];
    return { game: game?.integrationId ?? 'none', capabilities: game?.effects ?? [] };
  }

  #join() {
    const { game, capabilities } = this.#game();
    this.#lastCaps = JSON.stringify([game, capabilities]);
    this.#send({
      type: 'race.join',
      protocol: RACE_PROTOCOL,
      code: this.#o.code,
      name: this.#o.name.trim().slice(0, 20) || 'Player',
      game,
      capabilities,
      ...(this.#token ? { token: this.#token } : {}),
    });
  }

  #send(msg: PlayerToRoom) {
    try {
      this.#socket?.send(JSON.stringify(msg));
    } catch (error) {
      this.#log(`race: could not send ${msg.type}: ${String(error)}`);
    }
  }

  #onRoomMessage(data: unknown) {
    let raw: unknown;
    try {
      raw = JSON.parse(String(data));
    } catch {
      return;
    }
    const parsed = RoomToPlayer.safeParse(raw);
    if (!parsed.success) return;
    const msg = parsed.data;
    const now = this.#now();
    switch (msg.type) {
      case 'race.welcome':
        this.#token = msg.token;
        this.#update({ status: 'connected', me: msg.playerId, host: msg.host }, ['error']);
        return;
      case 'race.state': {
        if (msg.now !== undefined) this.#skew = msg.now - now;
        const startedNow = this.#view.phase !== 'racing' && msg.phase === 'racing';
        if (startedNow) {
          this.#learned = [];
          this.#missed = [];
          // First race question a few seconds after the start.
          const every = (msg.rules.askEverySeconds ?? 45) * 1000;
          this.#lastQuestionAt = now - every + 3000;
        }
        const me = msg.players.find((p) => p.id === (msg.you.id ?? this.#view.me));
        const remove: RemovableKey[] = [];
        if (msg.endsAt === undefined) remove.push('endsAt');
        if (msg.phase !== 'racing') remove.push('defend');
        if (startedNow) remove.push('ended');
        this.#raceBar(
          msg.phase === 'racing',
          msg.players,
          msg.rules.goal,
          msg.you.id ?? this.#view.me,
        );
        this.#update(
          {
            phase: msg.phase,
            rules: msg.rules,
            players: msg.players,
            hand: msg.you.hand,
            host: me?.host ?? this.#view.host,
            ...(msg.you.id ? { me: msg.you.id } : {}),
            ...(msg.endsAt !== undefined ? { endsAt: msg.endsAt - this.#skew } : {}),
            ...(msg.you.sabotageReadyAt !== undefined
              ? { sabotageReadyAt: msg.you.sabotageReadyAt - this.#skew }
              : {}),
          },
          remove,
        );
        return;
      }
      case 'race.card':
        this.#log(`race: new card ${msg.card.kind} (${msg.reason})`);
        return;
      case 'race.attack':
        return this.#defend(msg.attackId, msg.from, msg.card.kind, msg.defendSeconds);
      case 'race.apply':
        return this.#apply(msg);
      case 'race.event':
        return this.#onEvent(msg);
      case 'race.ended': {
        const winnerName = msg.standings.find((s) => s.id === msg.winner)?.name;
        this.#update(
          {
            phase: 'ended',
            ended: {
              ...(msg.winner ? { winner: msg.winner } : {}),
              ...(winnerName ? { winnerName } : {}),
              ...(msg.reason ? { reason: msg.reason } : {}),
              standings: msg.standings,
              learned: [...new Set(this.#learned)],
              missed: this.#missed.filter(
                (m, i, all) => all.findIndex((x) => x.prompt === m.prompt) === i,
              ),
            },
          },
          ['defend'],
        );
        const text = this.#text();
        this.#showInGame(
          winnerName ? format(text.banner.won, { name: winnerName }) : text.banner.draw,
        );
        return;
      }
      case 'race.error':
        this.#log(`race: ${msg.code}: ${msg.message}`);
        this.#update({ error: { code: msg.code, message: msg.message } });
        return;
    }
  }

  #name(id: string | undefined): string | undefined {
    return id ? this.#view.players.find((p) => p.id === id)?.name : undefined;
  }

  #onEvent(msg: Extract<RoomToPlayer, { type: 'race.event' }>) {
    const me = this.#view.me;
    const item: RaceFeedItem = {
      id: ++this.#feedId,
      kind: msg.kind,
      ...(msg.from ? { from: msg.from } : {}),
      ...(msg.to ? { to: msg.to } : {}),
      ...(msg.card ? { card: msg.card } : {}),
      ...nameField('fromName', this.#name(msg.from)),
      ...nameField('toName', this.#name(msg.to)),
      mine: msg.from === me || msg.to === me,
      at: this.#now(),
    };
    this.#update({ feed: [...this.#view.feed, item].slice(-8) });
    const text = this.#text();
    // Fallbacks for this player: a boost the game cannot do becomes XP; a sabotage a cheer.
    if (msg.kind === 'fallback' && msg.to === me && msg.card) {
      if (!isSabotage(msg.card) && msg.from === me) {
        this.#hubSend(this.#o.hub.engine.addXp(this.#o.fallbackXp ?? 15));
      } else if (isSabotage(msg.card)) {
        this.#showInGame(format(text.banner.cheer, { name: item.fromName ?? '' }));
      }
    }
  }

  /** Attacked: a quick question from the player's own pack, with the room's time limit. */
  #defend(attackId: string, from: string, card: CardKind, seconds: number) {
    const fromName = this.#name(from) ?? '';
    const text = this.#text();
    this.#update({
      defend: { attackId, from, fromName, card, endsAt: this.#now() + seconds * 1000 },
    });
    this.#showInGame(
      format(text.banner.attack, { name: fromName, card: lookup(text.cards, card) ?? card }),
    );
    const out = this.#o.hub.engine.askNow('race.defend', {
      force: true,
      timeLimitSeconds: seconds,
      kinds: DEFEND_KINDS,
      xpOnly: true,
    });
    const challenge = out.find((o) => o.message.type === 'challenge')?.message;
    if (challenge?.type !== 'challenge') {
      this.#send({ type: 'race.defend', attackId, correct: false });
      this.#update({}, ['defend']);
      return;
    }
    this.#defends.set(challenge.id, attackId);
    this.#hubSend(out);
  }

  /** The room says: apply this card's effect in this player's game. */
  #apply(msg: Extract<RoomToPlayer, { type: 'race.apply' }>) {
    const ids = {
      ...(msg.attackId ? { attackId: msg.attackId } : {}),
      ...(msg.boostId ? { boostId: msg.boostId } : {}),
    };
    const game = this.#o.hub.engine.state().games[0];
    if (!game?.effects.includes(msg.effect.name)) {
      this.#send({ type: 'race.effect', ...ids, status: 'rejected' });
      return;
    }
    const effectId = `race-${randomUUID()}`;
    const timer = setTimeout(() => {
      if (!this.#effects.delete(effectId)) return;
      this.#send({ type: 'race.effect', ...ids, status: 'failed' });
    }, 25_000); // the mod may hold a sabotage up to 20 s while a question card is open
    timer.unref?.();
    this.#effects.set(effectId, { ...ids, timer });
    this.#hubSend([
      {
        to: 'game',
        integrationId: game.integrationId,
        message: { type: 'effect', id: effectId, name: msg.effect.name, params: msg.effect.params },
      },
    ]);
  }

  #onEffectResult(effectId: string, status: 'applied' | 'rejected' | 'failed') {
    const pending = this.#effects.get(effectId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.#effects.delete(effectId);
    const { timer: _timer, ...ids } = pending;
    this.#send({ type: 'race.effect', ...ids, status });
  }

  // ─── Hub ────────────────────────────────────────────────────────────────────

  #onHubOutbound(item: Outbound) {
    const m = item.message;
    if (item.to === 'clients' && m.type === 'state') {
      // The game changed (connected, another game): tell the room what it can apply now.
      const { game, capabilities } = this.#game();
      const caps = JSON.stringify([game, capabilities]);
      if (this.#token && caps !== this.#lastCaps && this.#view.status === 'connected') {
        queueMicrotask(() => this.#join());
      }
      return;
    }
    if (item.to !== 'clients') return;
    if (m.type === 'challenge') {
      this.#prompts.set(m.id, m.view.prompt);
      if (this.#prompts.size > 200) this.#prompts.delete(this.#prompts.keys().next().value ?? '');
      this.#lastQuestionAt = this.#now();
      return;
    }
    if (m.type !== 'feedback') return;
    this.#lastQuestionAt = this.#now();
    const attackId = this.#defends.get(m.challengeId);
    if (this.#view.phase === 'racing') {
      const prompt = this.#prompts.get(m.challengeId);
      if (prompt && m.correct) this.#learned.push(prompt);
      if (prompt && !m.correct) this.#missed.push({ prompt, explanation: m.explanation });
    }
    if (attackId) {
      this.#defends.delete(m.challengeId);
      this.#send({ type: 'race.defend', attackId, correct: m.correct });
      if (this.#view.defend?.attackId === attackId) {
        this.#update({}, ['defend']);
        if (m.correct) this.#showInGame(this.#text().banner.defended);
      }
      return;
    }
    if (this.#view.phase === 'racing') this.#send({ type: 'race.answer', correct: m.correct });
  }

  #hubSend(out: Outbound[]) {
    if (out.length) queueMicrotask(() => this.#o.hub.send(out));
  }

  /**
   * The game's own race bar (Hollow Knight: hollow-knight:race.status), when it declares one:
   * updated on every state change while racing, hidden at the end.
   */
  #raceBar(racing: boolean, players: RacePlayerView[], goal: number, me: string | undefined) {
    const game = this.#o.hub.engine.state().games[0];
    if (!game?.effects.includes('hollow-knight:race.status')) return;
    const shown = racing
      ? players.map((p) => ({
          name: p.name,
          right: p.right,
          ...(p.id === me ? { you: true } : {}),
        }))
      : [];
    const key = JSON.stringify([racing, shown, goal]);
    if (key === this.#lastBar) return;
    if (!racing && this.#lastBar === '') return; // never shown: nothing to hide
    this.#lastBar = racing ? key : '';
    this.#hubSend([
      {
        to: 'game',
        integrationId: game.integrationId,
        message: {
          type: 'effect',
          id: `race-bar-${randomUUID()}`,
          name: 'hollow-knight:race.status',
          params: { players: shown, goal, visible: racing },
        },
      },
    ]);
  }

  /** A short line in the game (Hollow Knight shows it until the mod has its own race UI). */
  #showInGame(text: string) {
    const game = this.#o.hub.engine.state().games[0];
    if (!text || !game?.effects.includes('message.show')) return;
    this.#hubSend([
      {
        to: 'game',
        integrationId: game.integrationId,
        message: {
          type: 'effect',
          id: `race-msg-${randomUUID()}`,
          name: 'message.show',
          params: { text, language: this.#o.language ?? 'en' },
        },
      },
    ]);
  }

  #text() {
    return messages(this.#o.language ?? 'en').race;
  }

  #update(patch: Partial<RaceView>, remove: RemovableKey[] = []) {
    const next: RaceView = { ...this.#view, ...patch };
    for (const key of remove) delete next[key];
    this.#view = next;
    for (const listener of this.#listeners) listener(this.#view);
  }
}

function nameField<K extends string>(key: K, name: string | undefined): { [P in K]?: string } {
  return (name === undefined ? {} : { [key]: name }) as { [P in K]?: string };
}

const lookup = (table: object, key: string): string | undefined =>
  (table as Record<string, string>)[key];

/** The card's game effect, for UI text ("Darkness: 10 s"). */
export function cardEffect(kind: CardKind) {
  return CARD_EFFECTS[kind];
}
