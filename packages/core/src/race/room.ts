import {
  CARD_EFFECTS,
  type Card,
  type CardKind,
  isSabotage,
  normalizeRaceCode,
  PlayerToRoom,
  RACE_CODE_ALPHABET,
  RACE_CODE_LENGTH,
  RACE_MAX_PLAYERS,
  RACE_PROTOCOL,
  type RaceEnded,
  type RaceEvent,
  type RacePhase,
  type RacePlayerView,
  type RaceRules,
  type RaceRulesPatch,
  RaceRulesPatch as RaceRulesPatchSchema,
  type RaceStanding,
  type RoomToPlayer,
  resolveRaceRules,
} from '@game-learning/protocol/race';

/**
 * The Study race room (race/1), as pure logic: no IO, no timers, the clock is passed in.
 * The LAN host (in the hub) and the online relay (a Durable Object) both run this module, so the
 * rules are the same everywhere. See docs/STUDY-RACE.md.
 *
 *   const room = createRoom('ACDEFG');
 *   send(room.handle(connId, JSON.parse(text), Date.now()));   // each incoming message
 *   send(room.disconnect(connId, Date.now()));                 // socket closed
 *   send(room.tick(Date.now()));                               // every second or at nextDeadline()
 *
 * `connId` is whatever the caller uses to tell connections apart. Every output is addressed to
 * one connection. State is plain JSON (`snapshot()` / `restoreRoom()`), for hosts that sleep.
 */

/** A message for one connection. */
export interface Outgoing {
  to: string;
  msg: RoomToPlayer;
}

export interface RoomOptions {
  /** Random number in [0, 1), for dealing cards. Default Math.random. */
  random?: () => number;
  /** Makes a secret rejoin token. Default: 24 hex chars from crypto.getRandomValues. */
  token?: () => string;
}

interface PlayerState {
  id: string;
  token: string;
  name: string;
  game: string;
  capabilities: string[];
  conn: string | null;
  ready: boolean;
  right: number;
  answered: number;
  hand: Card[];
  ward: boolean;
  cardsPlayed: number;
  defended: number;
  lastSabotageAt: number | null;
  lastTargetedAt: number | null;
  joinOrder: number;
}

interface PendingAttack {
  id: string;
  from: string;
  to: string;
  card: Card;
  /** Room clock when the defend question times out (with a little grace for the network). */
  deadline: number;
}

interface PendingEffect {
  /** attackId or boostId */
  id: string;
  kind: 'attack' | 'boost';
  from: string;
  to: string;
  card: CardKind;
  expires: number;
}

/** Everything the room knows, as plain JSON. */
export interface RoomSnapshot {
  version: 1;
  code: string;
  rules: RaceRules;
  baseRules: RaceRules;
  phase: RacePhase;
  hostId: string | null;
  players: PlayerState[];
  attacks: PendingAttack[];
  effects: PendingEffect[];
  startedAt: number | null;
  endsAt: number | null;
  ended: RaceEnded | null;
  counter: number;
}

export interface Room {
  readonly code: string;
  readonly phase: RacePhase;
  readonly rules: RaceRules;
  /** Number of players (connected or not). */
  readonly size: number;
  /** True when no player is connected (a host may close the room). */
  readonly empty: boolean;
  /** Handle one message from a connection (an object, or JSON text). */
  handle(connId: string, msg: unknown, now: number): Outgoing[];
  /** The connection closed. The player keeps their place and can rejoin with their token. */
  disconnect(connId: string, now: number): Outgoing[];
  /** Time passes: defend questions time out, the race ends on time. */
  tick(now: number): Outgoing[];
  /** Earliest room-clock time when tick() has something to do, if any. */
  nextDeadline(): number | undefined;
  /** Player views (for logs and tests). */
  players(): RacePlayerView[];
  snapshot(): RoomSnapshot;
}

/** Seconds of grace after a defend question's time limit, for the network round trip. */
export const DEFEND_GRACE_MS = 3000;
/** How long the room waits for a race.effect before forgetting it (games may hold a sabotage 20 s). */
export const EFFECT_WAIT_MS = 30_000;
const MIN_PLAYERS = 2;

function defaultToken(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A new random room code (6 characters, no look-alikes). */
export function makeRoomCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < RACE_CODE_LENGTH; i++)
    code += RACE_CODE_ALPHABET[Math.floor(random() * RACE_CODE_ALPHABET.length)];
  return code;
}

export function createRoom(code: string, rules?: RaceRulesPatch, options?: RoomOptions): Room {
  const base = resolveRaceRules(rules);
  const snapshot: RoomSnapshot = {
    version: 1,
    code: normalizeRaceCode(code),
    rules: base,
    baseRules: base,
    phase: 'lobby',
    hostId: null,
    players: [],
    attacks: [],
    effects: [],
    startedAt: null,
    endsAt: null,
    ended: null,
    counter: 0,
  };
  return restoreRoom(snapshot, options);
}

export function restoreRoom(snapshot: RoomSnapshot, options: RoomOptions = {}): Room {
  const s: RoomSnapshot = structuredClone(snapshot);
  const random = options.random ?? Math.random;
  const makeToken = options.token ?? defaultToken;

  const nextId = (prefix: string) => `${prefix}${++s.counter}`;
  const byConn = (conn: string) => s.players.find((p) => p.conn === conn);
  const byId = (id: string) => s.players.find((p) => p.id === id);
  const connected = () => s.players.filter((p) => p.conn !== null);

  const err = (to: string, code: string, message: string): Outgoing => ({
    to,
    msg: { type: 'race.error', code, message },
  });

  function view(p: PlayerState): RacePlayerView {
    return {
      id: p.id,
      name: p.name,
      game: p.game,
      ready: p.ready,
      right: p.right,
      answered: p.answered,
      hand: p.hand.length,
      ward: p.ward,
      connected: p.conn !== null,
      host: p.id === s.hostId,
    };
  }

  function stateFor(p: PlayerState, now: number): RoomToPlayer {
    const sabotageReadyAt =
      p.lastSabotageAt === null
        ? undefined
        : p.lastSabotageAt + s.rules.sabotageCooldownSeconds * 1000;
    return {
      type: 'race.state',
      phase: s.phase,
      rules: s.rules,
      players: s.players.map(view),
      ...(s.endsAt !== null ? { endsAt: s.endsAt } : {}),
      now,
      you: {
        hand: p.hand.map((c) => ({ ...c })),
        id: p.id,
        ...(sabotageReadyAt !== undefined ? { sabotageReadyAt } : {}),
      },
      code: s.code,
    };
  }

  function broadcastState(now: number): Outgoing[] {
    return connected().map((p) => ({ to: p.conn as string, msg: stateFor(p, now) }));
  }

  function broadcast(msg: RoomToPlayer): Outgoing[] {
    return connected().map((p) => ({ to: p.conn as string, msg }));
  }

  function event(kind: RaceEvent['kind'], fields: Omit<RaceEvent, 'type' | 'kind'> = {}) {
    return broadcast({ type: 'race.event', kind, ...fields });
  }

  function sendTo(p: PlayerState, msg: RoomToPlayer): Outgoing[] {
    return p.conn === null ? [] : [{ to: p.conn, msg }];
  }

  function ensureHost(): void {
    const host = s.hostId ? byId(s.hostId) : undefined;
    if (host?.conn) return;
    // Host gone (left, or dropped in the lobby): the earliest connected player takes over.
    if (!host || s.phase === 'lobby') {
      const next = connected().sort((a, b) => a.joinOrder - b.joinOrder)[0];
      if (next) s.hostId = next.id;
      else if (!host) s.hostId = null;
    }
  }

  function standings(): RaceStanding[] {
    return [...s.players]
      .sort((a, b) => b.right - a.right || a.answered - b.answered || a.joinOrder - b.joinOrder)
      .map((p) => ({
        id: p.id,
        name: p.name,
        right: p.right,
        answered: p.answered,
        cardsPlayed: p.cardsPlayed,
        defended: p.defended,
      }));
  }

  function end(now: number, reason: NonNullable<RaceEnded['reason']>, winner?: string) {
    s.phase = 'ended';
    s.attacks = [];
    s.effects = [];
    if (winner === undefined && reason !== 'goal') {
      // Most right answers; tie: fewer questions asked; still tied: a draw.
      const [a, b] = standings();
      if (a && (!b || a.right !== b.right || a.answered !== b.answered)) winner = a.id;
    }
    const ended: RaceEnded = {
      type: 'race.ended',
      ...(winner !== undefined ? { winner } : {}),
      standings: standings(),
      reason,
    };
    s.ended = ended;
    for (const p of s.players) p.ready = false;
    return [...broadcast(ended), ...broadcastState(now)];
  }

  function deal(p: PlayerState, reason: 'answer' | 'catch-up'): Outgoing[] {
    if (p.hand.length >= s.rules.handSize) return []; // a full hand loses the new card
    const kinds = s.rules.cards;
    const kind = kinds[Math.min(kinds.length - 1, Math.floor(random() * kinds.length))] as CardKind;
    const card: Card = { id: nextId('c'), kind };
    p.hand.push(card);
    return sendTo(p, { type: 'race.card', card: { ...card }, reason });
  }

  /** The sabotage or boost reaches the player's game, or falls back when it cannot apply it. */
  function apply(
    kind: 'attack' | 'boost',
    id: string,
    from: PlayerState,
    to: PlayerState,
    card: CardKind,
    now: number,
  ): Outgoing[] {
    const effect = CARD_EFFECTS[card];
    if (!effect || to.conn === null || !to.capabilities.includes(effect.name))
      return event('fallback', { from: from.id, to: to.id, card });
    s.effects.push({ id, kind, from: from.id, to: to.id, card, expires: now + EFFECT_WAIT_MS });
    return sendTo(to, {
      type: 'race.apply',
      ...(kind === 'attack' ? { attackId: id } : { boostId: id }),
      effect: { name: effect.name, params: { ...effect.params } },
      from: from.id,
      card,
    });
  }

  function onJoin(
    conn: string,
    msg: Extract<PlayerToRoom, { type: 'race.join' }>,
    now: number,
  ): Outgoing[] {
    if (msg.protocol !== RACE_PROTOCOL)
      return [err(conn, 'unsupported-protocol', `This room speaks ${RACE_PROTOCOL}.`)];
    if (normalizeRaceCode(msg.code) !== s.code)
      return [err(conn, 'wrong-code', 'That room code is not this room.')];

    const already = byConn(conn);
    let p = msg.token ? s.players.find((x) => x.token === msg.token) : undefined;
    if (msg.token && !p && s.phase !== 'lobby')
      return [err(conn, 'unknown-token', 'This race has started; you are not in it.')];
    if (already && p && already !== p)
      return [err(conn, 'bad-message', 'This connection already joined as another player.')];
    p ??= already;

    if (p) {
      // Rejoin (new connection, or the same one again).
      const out: Outgoing[] = [];
      if (p.conn !== null && p.conn !== conn)
        out.push(err(p.conn, 'replaced', 'Joined again elsewhere.'));
      const wasConnected = p.conn !== null;
      p.conn = conn;
      p.game = msg.game;
      p.capabilities = [...msg.capabilities];
      ensureHost();
      out.push({
        to: conn,
        msg: { type: 'race.welcome', playerId: p.id, token: p.token, host: p.id === s.hostId },
      });
      if (!wasConnected) out.push(...event('joined', { from: p.id }));
      out.push(...broadcastState(now));
      // A defend question still waiting for this player: ask again.
      for (const a of s.attacks.filter((x) => x.to === p.id)) {
        out.push({
          to: conn,
          msg: {
            type: 'race.attack',
            attackId: a.id,
            from: a.from,
            card: { ...a.card },
            defendSeconds: Math.max(1, Math.ceil((a.deadline - DEFEND_GRACE_MS - now) / 1000)),
          },
        });
      }
      if (s.ended && s.phase === 'ended') out.push({ to: conn, msg: s.ended });
      return out;
    }

    if (s.phase !== 'lobby') return [err(conn, 'wrong-phase', 'This race has already started.')];
    if (s.players.length >= RACE_MAX_PLAYERS)
      return [err(conn, 'room-full', `A room holds at most ${RACE_MAX_PLAYERS} players.`)];

    const taken = new Set(s.players.map((x) => x.name.toLowerCase()));
    let name = msg.name.trim();
    for (let n = 2; taken.has(name.toLowerCase()); n++)
      name = `${msg.name.trim().slice(0, 17)} ${n}`;

    const player: PlayerState = {
      id: nextId('p'),
      token: makeToken(),
      name,
      game: msg.game,
      capabilities: [...msg.capabilities],
      conn,
      ready: false,
      right: 0,
      answered: 0,
      hand: [],
      ward: false,
      cardsPlayed: 0,
      defended: 0,
      lastSabotageAt: null,
      lastTargetedAt: null,
      joinOrder: s.counter,
    };
    s.players.push(player);
    if (s.hostId === null) s.hostId = player.id;
    ensureHost();
    return [
      {
        to: conn,
        msg: {
          type: 'race.welcome',
          playerId: player.id,
          token: player.token,
          host: player.id === s.hostId,
        },
      },
      ...event('joined', { from: player.id }),
      ...broadcastState(now),
    ];
  }

  function onStart(p: PlayerState, conn: string, patch: unknown, now: number): Outgoing[] {
    if (p.id !== s.hostId) return [err(conn, 'not-host', 'Only the host can start the race.')];
    if (s.phase === 'racing') return [err(conn, 'wrong-phase', 'The race is already on.')];
    const present = connected();
    if (present.length < MIN_PLAYERS)
      return [err(conn, 'not-ready', `A race needs at least ${MIN_PLAYERS} players.`)];
    if (present.some((x) => x.id !== s.hostId && !x.ready))
      return [err(conn, 'not-ready', 'Wait until everyone is ready.')];
    let rules = s.baseRules;
    if (patch !== undefined) {
      const parsed = RaceRulesPatchSchema.safeParse(patch);
      if (!parsed.success) return [err(conn, 'bad-message', 'Those race rules are not valid.')];
      rules = resolveRaceRules(s.baseRules, parsed.data);
    }
    s.rules = rules;
    // Players who left the lobby for good do not race.
    s.players = s.players.filter((x) => x.conn !== null);
    for (const x of s.players) {
      Object.assign(x, {
        ready: false,
        right: 0,
        answered: 0,
        hand: [],
        ward: false,
        cardsPlayed: 0,
        defended: 0,
        lastSabotageAt: null,
        lastTargetedAt: null,
      });
    }
    s.phase = 'racing';
    s.attacks = [];
    s.effects = [];
    s.ended = null;
    s.startedAt = now;
    s.endsAt = rules.timeLimitMinutes > 0 ? now + rules.timeLimitMinutes * 60_000 : null;
    return broadcastState(now);
  }

  function onAnswer(p: PlayerState, correct: boolean, now: number): Outgoing[] {
    p.answered++;
    const out: Outgoing[] = [];
    if (correct) {
      const others = s.players.filter((x) => x !== p);
      const leader = Math.max(p.right, ...others.map((x) => x.right));
      const last = others.every((x) => x.right >= p.right);
      const behind = leader - p.right;
      p.right++;
      out.push(...deal(p, 'answer'));
      if (s.rules.catchUp && others.length > 0 && last && behind >= s.rules.catchUpBehind)
        out.push(...deal(p, 'catch-up'));
      if (p.right >= s.rules.goal) return [...out, ...end(now, 'goal', p.id)];
    }
    return [...out, ...broadcastState(now)];
  }

  function onPlay(
    p: PlayerState,
    conn: string,
    cardId: string,
    targetId: string | undefined,
    now: number,
  ): Outgoing[] {
    const index = p.hand.findIndex((c) => c.id === cardId);
    const card = p.hand[index];
    if (!card) return [err(conn, 'not-in-hand', 'That card is not in your hand.')];

    if (!isSabotage(card.kind)) {
      if (card.kind === 'ward' && p.ward)
        return [err(conn, 'already-warded', 'Your ward is already up.')];
      p.hand.splice(index, 1);
      p.cardsPlayed++;
      if (card.kind === 'ward') {
        p.ward = true;
        return [
          ...event('played', { from: p.id, to: p.id, card: card.kind }),
          ...broadcastState(now),
        ];
      }
      const boostId = nextId('b');
      const applied = apply('boost', boostId, p, p, card.kind, now);
      const played = applied.some((o) => o.msg.type === 'race.apply')
        ? event('played', { from: p.id, to: p.id, card: card.kind })
        : [];
      return [...played, ...applied, ...broadcastState(now)];
    }

    // Sabotage.
    if (
      p.lastSabotageAt !== null &&
      now < p.lastSabotageAt + s.rules.sabotageCooldownSeconds * 1000
    )
      return [err(conn, 'cooldown', 'Wait a little before the next sabotage.')];
    const rivals = s.players.filter((x) => x !== p && x.conn !== null);
    let target: PlayerState | undefined;
    if (targetId !== undefined) {
      target = rivals.find((x) => x.id === targetId);
      if (!target) return [err(conn, 'bad-target', 'Pick a rival who is in the race.')];
    } else if (rivals.length === 1) {
      target = rivals[0];
    } else {
      return [err(conn, 'bad-target', 'Pick which rival to send it to.')];
    }
    if (!target) return [err(conn, 'bad-target', 'Pick a rival who is in the race.')];
    if (
      s.attacks.some((a) => a.to === target.id) ||
      (target.lastTargetedAt !== null &&
        now < target.lastTargetedAt + s.rules.targetCooldownSeconds * 1000)
    )
      return [err(conn, 'target-cooldown', `${target.name} was hit a moment ago. Try later.`)];

    p.hand.splice(index, 1);
    p.cardsPlayed++;
    p.lastSabotageAt = now;
    target.lastTargetedAt = now;

    if (target.ward) {
      target.ward = false;
      return [
        ...event('blocked', { from: p.id, to: target.id, card: card.kind }),
        ...broadcastState(now),
      ];
    }
    const attackId = nextId('a');
    const out = event('played', { from: p.id, to: target.id, card: card.kind });
    if (s.rules.defendEnabled) {
      s.attacks.push({
        id: attackId,
        from: p.id,
        to: target.id,
        card: { ...card },
        deadline: now + s.rules.defendSeconds * 1000 + DEFEND_GRACE_MS,
      });
      out.push(
        ...sendTo(target, {
          type: 'race.attack',
          attackId,
          from: p.id,
          card: { ...card },
          defendSeconds: s.rules.defendSeconds,
        }),
      );
    } else {
      out.push(...apply('attack', attackId, p, target, card.kind, now));
    }
    return [...out, ...broadcastState(now)];
  }

  function resolveAttack(a: PendingAttack, defended: boolean, now: number): Outgoing[] {
    s.attacks = s.attacks.filter((x) => x !== a);
    const from = byId(a.from);
    const to = byId(a.to);
    if (!from || !to) return [];
    if (defended) {
      to.defended++;
      return [
        ...event('defended', { from: from.id, to: to.id, card: a.card.kind }),
        ...broadcastState(now),
      ];
    }
    return apply('attack', a.id, from, to, a.card.kind, now);
  }

  function onEffect(
    p: PlayerState,
    conn: string,
    id: string | undefined,
    status: 'applied' | 'rejected' | 'failed',
  ): Outgoing[] {
    const pending = s.effects.find((e) => e.id === id && e.to === p.id);
    if (!pending) return [err(conn, 'unknown-attack', 'No effect is waiting with that id.')];
    s.effects = s.effects.filter((e) => e !== pending);
    const fields = { from: pending.from, to: pending.to, card: pending.card };
    return event(status === 'applied' ? 'applied' : 'fallback', fields);
  }

  function handle(conn: string, raw: unknown, now: number): Outgoing[] {
    let input = raw;
    if (typeof raw === 'string') {
      try {
        input = JSON.parse(raw);
      } catch {
        return [err(conn, 'bad-message', 'Messages are JSON objects.')];
      }
    }
    const parsed = PlayerToRoom.safeParse(input);
    if (!parsed.success) return [err(conn, 'bad-message', 'That message is not valid race/1.')];
    const msg = parsed.data;
    if (msg.type === 'race.join') return onJoin(conn, msg, now);

    const p = byConn(conn);
    if (!p) return [err(conn, 'not-joined', 'Send race.join first.')];

    switch (msg.type) {
      case 'race.leave': {
        const out: Outgoing[] = [];
        p.conn = null;
        if (s.phase !== 'racing') {
          s.players = s.players.filter((x) => x !== p);
          s.attacks = s.attacks.filter((a) => a.to !== p.id && a.from !== p.id);
        }
        if (s.hostId === p.id) s.hostId = null;
        ensureHost();
        out.push(...event('left', { from: p.id }), ...broadcastState(now));
        return out;
      }
      case 'race.ready':
        if (s.phase === 'racing') return [err(conn, 'wrong-phase', 'The race is already on.')];
        p.ready = msg.ready;
        return broadcastState(now);
      case 'race.start':
        return onStart(p, conn, msg.rules, now);
      case 'race.answer':
        if (s.phase !== 'racing') return [err(conn, 'wrong-phase', 'The race is not on.')];
        return onAnswer(p, msg.correct, now);
      case 'race.play':
        if (s.phase !== 'racing') return [err(conn, 'wrong-phase', 'The race is not on.')];
        return onPlay(p, conn, msg.card, msg.target, now);
      case 'race.defend': {
        if (s.phase !== 'racing') return [err(conn, 'wrong-phase', 'The race is not on.')];
        const a = s.attacks.find((x) => x.id === msg.attackId && x.to === p.id);
        if (!a) return [err(conn, 'unknown-attack', 'That attack is over.')];
        return resolveAttack(a, msg.correct, now);
      }
      case 'race.effect':
        return onEffect(p, conn, msg.attackId ?? msg.boostId, msg.status);
    }
  }

  function disconnect(conn: string, now: number): Outgoing[] {
    const p = byConn(conn);
    if (!p) return [];
    p.conn = null;
    ensureHost();
    return [...event('left', { from: p.id }), ...broadcastState(now)];
  }

  function tick(now: number): Outgoing[] {
    const out: Outgoing[] = [];
    if (s.phase !== 'racing') return out;
    s.effects = s.effects.filter((e) => e.expires > now);
    for (const a of s.attacks.filter((x) => x.deadline <= now))
      out.push(...resolveAttack(a, false, now));
    if (s.endsAt !== null && now >= s.endsAt) out.push(...end(now, 'time'));
    return out;
  }

  function nextDeadline(): number | undefined {
    if (s.phase !== 'racing') return undefined;
    const times = [
      ...s.attacks.map((a) => a.deadline),
      ...s.effects.map((e) => e.expires),
      ...(s.endsAt !== null ? [s.endsAt] : []),
    ];
    return times.length ? Math.min(...times) : undefined;
  }

  return {
    get code() {
      return s.code;
    },
    get phase() {
      return s.phase;
    },
    get rules() {
      return s.rules;
    },
    get size() {
      return s.players.length;
    },
    get empty() {
      return connected().length === 0;
    },
    handle,
    disconnect,
    tick,
    nextDeadline,
    players: () => s.players.map(view),
    snapshot: () => structuredClone(s),
  };
}
