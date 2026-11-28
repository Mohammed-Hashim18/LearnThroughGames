import {
  type CardKind,
  DEFAULT_RACE_RULES,
  RACE_CODE_ALPHABET,
  type RaceRulesPatch,
  RoomToPlayer,
} from '@game-learning/protocol/race';
import { describe, expect, it } from 'vitest';
import {
  createRoom,
  DEFEND_GRACE_MS,
  makeRoomCode,
  type Outgoing,
  restoreRoom,
} from './room.ts';

const CODE = 'ACDEFG';
const ALL_EFFECTS = [
  'currency.grant',
  'health.restore',
  'hollow-knight:soul.grant',
  'hollow-knight:darkness',
  'hollow-knight:soul.drain',
  'hollow-knight:slow',
];

type Msg<T extends RoomToPlayer['type']> = Extract<RoomToPlayer, { type: T }>;

/** A test room with a fixed deck order and a clock. */
function setup(rules: RaceRulesPatch = {}, deck: CardKind[] = []) {
  let i = 0;
  const kinds = rules.cards ?? DEFAULT_RACE_RULES.cards;
  // random() picks deck[i] when given, else the first enabled card.
  const random = () => {
    const want = deck[i++];
    const index = want ? kinds.indexOf(want) : 0;
    return (index + 0.5) / kinds.length;
  };
  let tokens = 0;
  const room = createRoom(CODE, rules, { random, token: () => `tok${++tokens}` });
  const clock = { now: 1_000_000 };
  const log: Outgoing[] = [];
  const send = (conn: string, msg: unknown) => {
    const out = room.handle(conn, msg, clock.now);
    for (const o of out) expect(RoomToPlayer.safeParse(o.msg).success).toBe(true);
    log.push(...out);
    return out;
  };
  const join = (conn: string, name: string, capabilities = ALL_EFFECTS, token?: string) =>
    send(conn, {
      type: 'race.join',
      protocol: 'race/1',
      code: CODE,
      name,
      game: 'simulator',
      capabilities,
      ...(token ? { token } : {}),
    });
  return { room, clock, send, join, log };
}

const to = <T extends RoomToPlayer['type']>(out: Outgoing[], conn: string, type: T): Msg<T>[] =>
  out.filter((o) => o.to === conn && o.msg.type === type).map((o) => o.msg as Msg<T>);
const one = <T extends RoomToPlayer['type']>(out: Outgoing[], conn: string, type: T): Msg<T> => {
  const found = to(out, conn, type);
  expect(found, `${type} to ${conn}`).toHaveLength(1);
  return found[0] as Msg<T>;
};
const errorCode = (out: Outgoing[], conn: string) => one(out, conn, 'race.error').code;
const hand = (out: Outgoing[], conn: string) => {
  const states = to(out, conn, 'race.state');
  return states[states.length - 1]?.you.hand ?? [];
};

/** Two players A (host) and B, both ready and racing. */
function racing(rules: RaceRulesPatch = {}, deck: CardKind[] = [], bCaps = ALL_EFFECTS) {
  const t = setup(rules, deck);
  t.join('a', 'Ali');
  t.join('b', 'Sara', bCaps);
  t.send('b', { type: 'race.ready', ready: true });
  const out = t.send('a', { type: 'race.start' });
  expect(t.room.phase).toBe('racing');
  return { ...t, startOut: out };
}

/** A answers right once and gets the card at the head of the deck. */
function cardFor(t: ReturnType<typeof setup>, conn: string) {
  const out = t.send(conn, { type: 'race.answer', correct: true });
  return one(out, conn, 'race.card').card;
}

describe('room codes', () => {
  it('makes 6-character codes without look-alikes', () => {
    for (let i = 0; i < 50; i++) {
      const code = makeRoomCode();
      expect(code).toMatch(/^[A-Z0-9]{6}$/);
      for (const ch of code) expect(RACE_CODE_ALPHABET).toContain(ch);
      expect(code).not.toMatch(/[O0I1LS5Z2B8]/);
    }
  });

  it('accepts lower case and dashes when joining', () => {
    const t = setup();
    const out = t.send('a', {
      type: 'race.join',
      protocol: 'race/1',
      code: 'acd-efg',
      name: 'Ali',
      game: 'none',
      capabilities: [],
    });
    expect(one(out, 'a', 'race.welcome').host).toBe(true);
  });
});

describe('joining', () => {
  it('welcomes the first joiner as host and tells everyone', () => {
    const t = setup();
    const a = t.join('a', 'Ali');
    expect(one(a, 'a', 'race.welcome')).toEqual({
      type: 'race.welcome',
      playerId: 'p1',
      token: 'tok1',
      host: true,
    });
    const b = t.join('b', 'Sara');
    expect(one(b, 'b', 'race.welcome').host).toBe(false);
    expect(one(b, 'a', 'race.event')).toEqual({ type: 'race.event', kind: 'joined', from: 'p2' });
    const state = one(b, 'a', 'race.state');
    expect(state.phase).toBe('lobby');
    expect(state.rules).toEqual(DEFAULT_RACE_RULES);
    expect(state.players.map((p) => [p.name, p.host])).toEqual([
      ['Ali', true],
      ['Sara', false],
    ]);
  });

  it('refuses a fifth player', () => {
    const t = setup();
    for (const c of ['a', 'b', 'c', 'd']) t.join(c, c.toUpperCase());
    expect(errorCode(t.join('e', 'E'), 'e')).toBe('room-full');
    expect(t.room.size).toBe(4);
  });

  it('refuses the wrong code and the wrong protocol', () => {
    const t = setup();
    expect(
      errorCode(
        t.send('a', {
          type: 'race.join',
          protocol: 'race/1',
          code: 'XXXXXX',
          name: 'A',
          game: 'none',
          capabilities: [],
        }),
        'a',
      ),
    ).toBe('wrong-code');
    expect(
      errorCode(
        t.send('a', {
          type: 'race.join',
          protocol: 'race/2',
          code: CODE,
          name: 'A',
          game: 'none',
          capabilities: [],
        }),
        'a',
      ),
    ).toBe('unsupported-protocol');
  });

  it('gives a second "Sara" a different name', () => {
    const t = setup();
    t.join('a', 'Sara');
    const out = t.join('b', 'sara');
    expect(one(out, 'b', 'race.state').players.map((p) => p.name)).toEqual(['Sara', 'sara 2']);
  });

  it('does not let new players in once the race started', () => {
    const t = racing();
    expect(errorCode(t.join('c', 'Late'), 'c')).toBe('wrong-phase');
  });
});

describe('bad messages', () => {
  it('answers race.error, never throws', () => {
    const t = setup();
    expect(errorCode(t.send('a', 'not json'), 'a')).toBe('bad-message');
    expect(errorCode(t.send('a', { type: 'nope' }), 'a')).toBe('bad-message');
    expect(errorCode(t.send('a', null), 'a')).toBe('bad-message');
    expect(errorCode(t.send('a', { type: 'race.join', name: '' }), 'a')).toBe('bad-message');
    expect(errorCode(t.send('a', { type: 'race.ready', ready: true }), 'a')).toBe('not-joined');
    t.join('a', 'Ali');
    expect(errorCode(t.send('a', JSON.stringify({ type: 'race.answer' })), 'a')).toBe(
      'bad-message',
    );
    expect(errorCode(t.send('a', { type: 'race.answer', correct: true }), 'a')).toBe('wrong-phase');
    expect(errorCode(t.send('a', { type: 'race.play', card: 'c1' }), 'a')).toBe('wrong-phase');
  });

  it('accepts JSON text', () => {
    const t = setup();
    const out = t.send(
      'a',
      JSON.stringify({
        type: 'race.join',
        protocol: 'race/1',
        code: CODE,
        name: 'Ali',
        game: 'none',
        capabilities: [],
      }),
    );
    expect(one(out, 'a', 'race.welcome').playerId).toBe('p1');
  });
});

describe('starting', () => {
  it('only the host starts, with at least two players, when the others are ready', () => {
    const t = setup();
    t.join('a', 'Ali');
    expect(errorCode(t.send('a', { type: 'race.start' }), 'a')).toBe('not-ready');
    t.join('b', 'Sara');
    expect(errorCode(t.send('b', { type: 'race.start' }), 'b')).toBe('not-host');
    expect(errorCode(t.send('a', { type: 'race.start' }), 'a')).toBe('not-ready');
    t.send('b', { type: 'race.ready', ready: true });
    const out = t.send('a', { type: 'race.start', rules: { goal: 5, timeLimitMinutes: 1 } });
    const state = one(out, 'b', 'race.state');
    expect(state.phase).toBe('racing');
    expect(state.rules.goal).toBe(5);
    expect(state.endsAt).toBe(t.clock.now + 60_000);
    expect(errorCode(t.send('a', { type: 'race.start' }), 'a')).toBe('wrong-phase');
  });

  it('refuses invalid rules', () => {
    const t = setup();
    t.join('a', 'Ali');
    t.join('b', 'Sara');
    t.send('b', { type: 'race.ready', ready: true });
    expect(errorCode(t.send('a', { type: 'race.start', rules: { goal: -1 } }), 'a')).toBe(
      'bad-message',
    );
    expect(t.room.phase).toBe('lobby');
  });

  it('uses the rules the room was created with', () => {
    const t = racing({ goal: 3, defendSeconds: 5 });
    expect(t.room.rules.goal).toBe(3);
    expect(t.room.rules.defendSeconds).toBe(5);
    expect(t.room.rules.handSize).toBe(3);
  });
});

describe('answers and cards', () => {
  it('a right answer gives one card, a wrong one only counts', () => {
    const t = racing({}, ['geo']);
    const out = t.send('a', { type: 'race.answer', correct: true });
    const card = one(out, 'a', 'race.card');
    expect(card).toMatchObject({ reason: 'answer', card: { kind: 'geo' } });
    expect(to(out, 'b', 'race.card')).toHaveLength(0);
    const ali = one(out, 'b', 'race.state').players[0];
    expect(ali).toMatchObject({ right: 1, answered: 1, hand: 1 });
    const wrong = t.send('a', { type: 'race.answer', correct: false });
    expect(to(wrong, 'a', 'race.card')).toHaveLength(0);
    expect(one(wrong, 'a', 'race.state').players[0]).toMatchObject({ right: 1, answered: 2 });
  });

  it('a full hand loses the new card', () => {
    const t = racing({ handSize: 2, goal: 50 });
    t.send('a', { type: 'race.answer', correct: true });
    t.send('a', { type: 'race.answer', correct: true });
    const out = t.send('a', { type: 'race.answer', correct: true });
    expect(to(out, 'a', 'race.card')).toHaveLength(0);
    expect(hand(out, 'a')).toHaveLength(2);
    expect(one(out, 'a', 'race.state').players[0]?.right).toBe(3);
  });

  it('deals only enabled cards', () => {
    const t = racing({ cards: ['ward'], goal: 50, handSize: 5 });
    for (let i = 0; i < 4; i++) expect(cardFor(t, 'a').kind).toBe('ward');
  });

  it('catch-up: last place 5+ behind gets 2 cards', () => {
    const t = racing({ goal: 50, handSize: 5 });
    for (let i = 0; i < 5; i++) t.send('a', { type: 'race.answer', correct: true });
    const out = t.send('b', { type: 'race.answer', correct: true });
    expect(to(out, 'b', 'race.card').map((c) => c.reason)).toEqual(['answer', 'catch-up']);
    // Now 4 behind: one card.
    const next = t.send('b', { type: 'race.answer', correct: true });
    expect(to(next, 'b', 'race.card')).toHaveLength(1);
  });

  it('catch-up only for the last player, and can be turned off', () => {
    const t = setup({ goal: 50, handSize: 5 });
    t.join('a', 'A');
    t.join('b', 'B');
    t.join('c', 'C');
    t.send('b', { type: 'race.ready', ready: true });
    t.send('c', { type: 'race.ready', ready: true });
    t.send('a', { type: 'race.start' });
    for (let i = 0; i < 6; i++) t.send('a', { type: 'race.answer', correct: true });
    // B and C are both 6 behind and tied for last: both count as last.
    expect(to(t.send('b', { type: 'race.answer', correct: true }), 'b', 'race.card')).toHaveLength(
      2,
    );
    // C is now alone in last place (B has 1).
    expect(to(t.send('c', { type: 'race.answer', correct: true }), 'c', 'race.card')).toHaveLength(
      2,
    );
    const off = racing({ goal: 50, catchUp: false, handSize: 5 });
    for (let i = 0; i < 6; i++) off.send('a', { type: 'race.answer', correct: true });
    expect(
      to(off.send('b', { type: 'race.answer', correct: true }), 'b', 'race.card'),
    ).toHaveLength(1);
  });
});

describe('boosts', () => {
  it("geo is applied by the player's own game and confirmed", () => {
    const t = racing({}, ['geo']);
    const card = cardFor(t, 'a');
    const out = t.send('a', { type: 'race.play', card: card.id });
    const apply = one(out, 'a', 'race.apply');
    expect(apply.effect).toEqual({ name: 'currency.grant', params: { amount: 30 } });
    expect(apply.boostId).toBeDefined();
    expect(one(out, 'b', 'race.event')).toMatchObject({ kind: 'played', from: 'p1', card: 'geo' });
    expect(hand(out, 'a')).toHaveLength(0);
    const done = t.send('a', { type: 'race.effect', boostId: apply.boostId, status: 'applied' });
    expect(one(done, 'b', 'race.event')).toMatchObject({ kind: 'applied', card: 'geo' });
    // Twice: unknown.
    expect(
      errorCode(
        t.send('a', { type: 'race.effect', boostId: apply.boostId, status: 'applied' }),
        'a',
      ),
    ).toBe('unknown-attack');
  });

  it('a boost the game cannot apply falls back (XP), never claims the effect', () => {
    const t = setup({}, ['soul']);
    t.join('a', 'Ali', ['currency.grant']);
    t.join('b', 'Sara');
    t.send('b', { type: 'race.ready', ready: true });
    t.send('a', { type: 'race.start' });
    const card = cardFor(t, 'a');
    const out = t.send('a', { type: 'race.play', card: card.id });
    expect(to(out, 'a', 'race.apply')).toHaveLength(0);
    expect(one(out, 'a', 'race.event')).toMatchObject({
      kind: 'fallback',
      from: 'p1',
      to: 'p1',
      card: 'soul',
    });
  });

  it('a rejected boost is reported as a fallback', () => {
    const t = racing({}, ['mask']);
    const card = cardFor(t, 'a');
    const apply = one(t.send('a', { type: 'race.play', card: card.id }), 'a', 'race.apply');
    const out = t.send('a', { type: 'race.effect', boostId: apply.boostId, status: 'rejected' });
    expect(one(out, 'a', 'race.event').kind).toBe('fallback');
  });

  it('cannot play a card that is not in the hand', () => {
    const t = racing();
    expect(errorCode(t.send('a', { type: 'race.play', card: 'c99' }), 'a')).toBe('not-in-hand');
  });
});

describe('sabotage', () => {
  it('goes to the only rival, who gets a defend question', () => {
    const t = racing({}, ['darkness']);
    const card = cardFor(t, 'a');
    const out = t.send('a', { type: 'race.play', card: card.id });
    const attack = one(out, 'b', 'race.attack');
    expect(attack).toMatchObject({ from: 'p1', card: { kind: 'darkness' }, defendSeconds: 10 });
    expect(one(out, 'a', 'race.event')).toMatchObject({ kind: 'played', from: 'p1', to: 'p2' });
    expect(to(out, 'b', 'race.apply')).toHaveLength(0);
  });

  it("wrong defend: the effect applies to the target's game", () => {
    const t = racing({}, ['darkness']);
    const card = cardFor(t, 'a');
    const { attackId } = one(t.send('a', { type: 'race.play', card: card.id }), 'b', 'race.attack');
    const out = t.send('b', { type: 'race.defend', attackId, correct: false });
    const apply = one(out, 'b', 'race.apply');
    expect(apply).toMatchObject({
      attackId,
      effect: { name: 'hollow-knight:darkness', params: { seconds: 10 } },
      from: 'p1',
      card: 'darkness',
    });
    const done = t.send('b', { type: 'race.effect', attackId, status: 'applied' });
    expect(one(done, 'a', 'race.event')).toMatchObject({
      kind: 'applied',
      from: 'p1',
      to: 'p2',
      card: 'darkness',
    });
  });

  it('right defend cancels it', () => {
    const t = racing({}, ['soul-drain']);
    const card = cardFor(t, 'a');
    const { attackId } = one(t.send('a', { type: 'race.play', card: card.id }), 'b', 'race.attack');
    const out = t.send('b', { type: 'race.defend', attackId, correct: true });
    expect(to(out, 'b', 'race.apply')).toHaveLength(0);
    expect(one(out, 'a', 'race.event')).toMatchObject({ kind: 'defended', from: 'p1', to: 'p2' });
    // Only the target may defend, and only once.
    expect(errorCode(t.send('b', { type: 'race.defend', attackId, correct: true }), 'b')).toBe(
      'unknown-attack',
    );
  });

  it('only the target can answer the defend question', () => {
    const t = racing({}, ['darkness']);
    const card = cardFor(t, 'a');
    const { attackId } = one(t.send('a', { type: 'race.play', card: card.id }), 'b', 'race.attack');
    expect(errorCode(t.send('a', { type: 'race.defend', attackId, correct: true }), 'a')).toBe(
      'unknown-attack',
    );
  });

  it('defend time-out applies it', () => {
    const t = racing({}, ['heavy-feet']);
    const card = cardFor(t, 'a');
    const { attackId } = one(t.send('a', { type: 'race.play', card: card.id }), 'b', 'race.attack');
    t.clock.now += 10_000;
    expect(t.room.tick(t.clock.now)).toEqual([]);
    expect(t.room.nextDeadline()).toBe(t.clock.now + DEFEND_GRACE_MS);
    t.clock.now += DEFEND_GRACE_MS;
    const out = t.room.tick(t.clock.now);
    expect(one(out, 'b', 'race.apply')).toMatchObject({
      attackId,
      effect: { name: 'hollow-knight:slow', params: { seconds: 8, factor: 0.7 } },
    });
  });

  it('with defend off it applies at once', () => {
    const t = racing({ defendEnabled: false }, ['darkness']);
    const card = cardFor(t, 'a');
    const out = t.send('a', { type: 'race.play', card: card.id });
    expect(to(out, 'b', 'race.attack')).toHaveLength(0);
    expect(one(out, 'b', 'race.apply').effect.name).toBe('hollow-knight:darkness');
  });

  it("falls back to a cheer when the target's game cannot do it", () => {
    const t = racing({ defendEnabled: false }, ['darkness'], ['currency.grant']);
    const card = cardFor(t, 'a');
    const out = t.send('a', { type: 'race.play', card: card.id });
    expect(to(out, 'b', 'race.apply')).toHaveLength(0);
    expect(to(out, 'a', 'race.event').map((e) => e.kind)).toEqual(['played', 'fallback']);
    expect(to(out, 'a', 'race.event')[1]).toMatchObject({
      kind: 'fallback',
      from: 'p1',
      to: 'p2',
      card: 'darkness',
    });
  });

  it('a failed effect is reported as a fallback', () => {
    const t = racing({ defendEnabled: false }, ['darkness']);
    const card = cardFor(t, 'a');
    const apply = one(t.send('a', { type: 'race.play', card: card.id }), 'b', 'race.apply');
    const out = t.send('b', { type: 'race.effect', attackId: apply.attackId, status: 'failed' });
    expect(one(out, 'a', 'race.event').kind).toBe('fallback');
  });

  it('sender cooldown keeps the card in hand', () => {
    const t = racing({ goal: 50, targetCooldownSeconds: 0, defendEnabled: false, handSize: 5 }, [
      'darkness',
      'darkness',
    ]);
    const c1 = cardFor(t, 'a');
    const c2 = cardFor(t, 'a');
    t.send('a', { type: 'race.play', card: c1.id });
    t.clock.now += 19_000;
    const out = t.send('a', { type: 'race.play', card: c2.id });
    expect(errorCode(out, 'a')).toBe('cooldown');
    t.clock.now += 1_000;
    expect(one(t.send('a', { type: 'race.play', card: c2.id }), 'b', 'race.apply')).toBeDefined();
  });

  it('target cooldown: a player is hit at most once per 30 s by anyone', () => {
    const t = setup({ goal: 50, defendEnabled: false }, ['darkness', 'darkness']);
    t.join('a', 'A');
    t.join('b', 'B');
    t.join('c', 'C');
    t.send('b', { type: 'race.ready', ready: true });
    t.send('c', { type: 'race.ready', ready: true });
    t.send('a', { type: 'race.start' });
    const ca = cardFor(t, 'a');
    const cc = cardFor(t, 'c');
    t.send('a', { type: 'race.play', card: ca.id, target: 'p2' });
    t.clock.now += 29_000;
    expect(errorCode(t.send('c', { type: 'race.play', card: cc.id, target: 'p2' }), 'c')).toBe(
      'target-cooldown',
    );
    t.clock.now += 1_000;
    expect(
      one(t.send('c', { type: 'race.play', card: cc.id, target: 'p2' }), 'b', 'race.apply'),
    ).toBeDefined();
  });

  it('a target already defending cannot be hit again', () => {
    const t = setup({ goal: 50, targetCooldownSeconds: 0 }, ['darkness', 'darkness']);
    t.join('a', 'A');
    t.join('b', 'B');
    t.join('c', 'C');
    t.send('b', { type: 'race.ready', ready: true });
    t.send('c', { type: 'race.ready', ready: true });
    t.send('a', { type: 'race.start' });
    const ca = cardFor(t, 'a');
    const cc = cardFor(t, 'c');
    t.send('a', { type: 'race.play', card: ca.id, target: 'p2' });
    expect(errorCode(t.send('c', { type: 'race.play', card: cc.id, target: 'p2' }), 'c')).toBe(
      'target-cooldown',
    );
  });

  it('needs a target with two or more rivals, and a real one', () => {
    const t = setup({}, ['darkness']);
    t.join('a', 'A');
    t.join('b', 'B');
    t.join('c', 'C');
    t.send('b', { type: 'race.ready', ready: true });
    t.send('c', { type: 'race.ready', ready: true });
    t.send('a', { type: 'race.start' });
    const card = cardFor(t, 'a');
    expect(errorCode(t.send('a', { type: 'race.play', card: card.id }), 'a')).toBe('bad-target');
    expect(errorCode(t.send('a', { type: 'race.play', card: card.id, target: 'p1' }), 'a')).toBe(
      'bad-target',
    );
    expect(errorCode(t.send('a', { type: 'race.play', card: card.id, target: 'p9' }), 'a')).toBe(
      'bad-target',
    );
    const out = t.send('a', { type: 'race.play', card: card.id, target: 'p3' });
    expect(one(out, 'c', 'race.attack')).toBeDefined();
  });
});

describe('ward', () => {
  it('blocks the next sabotage, then is gone', () => {
    const t = racing({ goal: 50, sabotageCooldownSeconds: 0, targetCooldownSeconds: 0 }, [
      'ward',
      'darkness',
      'darkness',
    ]);
    const ward = cardFor(t, 'b');
    const w = t.send('b', { type: 'race.play', card: ward.id });
    expect(one(w, 'a', 'race.state').players[1]?.ward).toBe(true);
    expect(one(w, 'a', 'race.event')).toMatchObject({ kind: 'played', from: 'p2', card: 'ward' });

    const d1 = cardFor(t, 'a');
    const blocked = t.send('a', { type: 'race.play', card: d1.id });
    expect(to(blocked, 'b', 'race.attack')).toHaveLength(0);
    expect(one(blocked, 'a', 'race.event')).toMatchObject({
      kind: 'blocked',
      from: 'p1',
      to: 'p2',
      card: 'darkness',
    });
    expect(one(blocked, 'a', 'race.state').players[1]?.ward).toBe(false);

    const d2 = cardFor(t, 'a');
    expect(one(t.send('a', { type: 'race.play', card: d2.id }), 'b', 'race.attack')).toBeDefined();
  });

  it('a second ward while one is up stays in the hand', () => {
    const t = racing({ goal: 50 }, ['ward', 'ward']);
    const w1 = cardFor(t, 'a');
    const w2 = cardFor(t, 'a');
    t.send('a', { type: 'race.play', card: w1.id });
    expect(errorCode(t.send('a', { type: 'race.play', card: w2.id }), 'a')).toBe('already-warded');
  });
});

describe('the end', () => {
  it('ends when someone reaches the goal', () => {
    const t = racing({ goal: 2 });
    t.send('b', { type: 'race.answer', correct: false });
    t.send('a', { type: 'race.answer', correct: true });
    const out = t.send('a', { type: 'race.answer', correct: true });
    const ended = one(out, 'b', 'race.ended');
    expect(ended.winner).toBe('p1');
    expect(ended.reason).toBe('goal');
    expect(ended.standings).toEqual([
      { id: 'p1', name: 'Ali', right: 2, answered: 2, cardsPlayed: 0, defended: 0 },
      { id: 'p2', name: 'Sara', right: 0, answered: 1, cardsPlayed: 0, defended: 0 },
    ]);
    expect(t.room.phase).toBe('ended');
    expect(errorCode(t.send('a', { type: 'race.answer', correct: true }), 'a')).toBe('wrong-phase');
  });

  it('ends on time: most right answers wins', () => {
    const t = racing({ timeLimitMinutes: 1 });
    t.send('b', { type: 'race.answer', correct: true });
    t.clock.now += 59_999;
    expect(t.room.tick(t.clock.now)).toEqual([]);
    t.clock.now += 1;
    const out = t.room.tick(t.clock.now);
    expect(one(out, 'a', 'race.ended')).toMatchObject({ winner: 'p2', reason: 'time' });
    expect(t.room.nextDeadline()).toBeUndefined();
  });

  it('a tie on time goes to fewer questions asked', () => {
    const t = racing({ timeLimitMinutes: 1 });
    t.send('a', { type: 'race.answer', correct: true });
    t.send('a', { type: 'race.answer', correct: false });
    t.send('b', { type: 'race.answer', correct: true });
    t.clock.now += 60_000;
    const ended = one(t.room.tick(t.clock.now), 'a', 'race.ended');
    expect(ended.winner).toBe('p2');
    expect(ended.standings.map((s) => s.id)).toEqual(['p2', 'p1']);
  });

  it('a full tie is a draw', () => {
    const t = racing({ timeLimitMinutes: 1 });
    t.send('a', { type: 'race.answer', correct: true });
    t.send('b', { type: 'race.answer', correct: true });
    t.clock.now += 60_000;
    const ended = one(t.room.tick(t.clock.now), 'a', 'race.ended');
    expect(ended.winner).toBeUndefined();
  });

  it('no time limit when timeLimitMinutes is 0', () => {
    const t = racing({ timeLimitMinutes: 0 });
    expect(one(t.startOut, 'a', 'race.state').endsAt).toBeUndefined();
    t.clock.now += 10 * 3600_000;
    expect(t.room.tick(t.clock.now)).toEqual([]);
  });

  it('the host can start a new race after the end', () => {
    const t = racing({ goal: 1 });
    t.send('a', { type: 'race.answer', correct: true });
    expect(t.room.phase).toBe('ended');
    expect(errorCode(t.send('a', { type: 'race.start' }), 'a')).toBe('not-ready');
    t.send('b', { type: 'race.ready', ready: true });
    const out = t.send('a', { type: 'race.start' });
    expect(one(out, 'a', 'race.state').players.map((p) => p.right)).toEqual([0, 0]);
  });
});

describe('connections', () => {
  it('rejoin with the token keeps score and hand', () => {
    const t = racing({ goal: 50 }, ['geo']);
    const welcomeB = t.log.find((o) => o.to === 'b' && o.msg.type === 'race.welcome')
      ?.msg as Msg<'race.welcome'>;
    t.send('b', { type: 'race.answer', correct: true });
    const gone = t.room.disconnect('b', t.clock.now);
    expect(one(gone, 'a', 'race.event')).toMatchObject({ kind: 'left', from: 'p2' });
    expect(one(gone, 'a', 'race.state').players[1]?.connected).toBe(false);
    expect(t.room.disconnect('b', t.clock.now)).toEqual([]);

    const back = t.join('b2', 'Sara', ALL_EFFECTS, welcomeB.token);
    expect(one(back, 'b2', 'race.welcome').playerId).toBe('p2');
    const state = one(back, 'b2', 'race.state');
    expect(state.players[1]).toMatchObject({ right: 1, connected: true });
    expect(state.you.hand).toHaveLength(1);
    expect(one(back, 'a', 'race.event').kind).toBe('joined');
    // The old connection id means nothing any more.
    expect(errorCode(t.send('b', { type: 'race.answer', correct: true }), 'b')).toBe('not-joined');
  });

  it('a pending defend question is asked again after rejoin', () => {
    const t = racing({}, ['darkness']);
    const card = cardFor(t, 'a');
    const { attackId } = one(t.send('a', { type: 'race.play', card: card.id }), 'b', 'race.attack');
    t.room.disconnect('b', t.clock.now);
    t.clock.now += 4_000;
    const back = t.join('b2', 'Sara', ALL_EFFECTS, 'tok2');
    const again = one(back, 'b2', 'race.attack');
    expect(again).toMatchObject({ attackId, defendSeconds: 6 });
  });

  it('an unknown token cannot join a running race', () => {
    const t = racing();
    expect(errorCode(t.join('x', 'X', [], 'nope'), 'x')).toBe('unknown-token');
  });

  it('an attack on a player who dropped falls back when it times out', () => {
    const t = racing({}, ['darkness']);
    const card = cardFor(t, 'a');
    t.send('a', { type: 'race.play', card: card.id });
    t.room.disconnect('b', t.clock.now);
    t.clock.now += 20_000;
    expect(one(t.room.tick(t.clock.now), 'a', 'race.event').kind).toBe('fallback');
  });

  it('host passes on when the host leaves the lobby', () => {
    const t = setup();
    t.join('a', 'A');
    t.join('b', 'B');
    const out = t.send('a', { type: 'race.leave' });
    expect(one(out, 'b', 'race.state').players).toEqual([
      expect.objectContaining({ id: 'p2', host: true }),
    ]);
    t.join('c', 'C');
    t.send('c', { type: 'race.ready', ready: true });
    expect(one(t.send('b', { type: 'race.start' }), 'c', 'race.state').phase).toBe('racing');
  });

  it('leaving mid-race keeps the player in the standings', () => {
    const t = racing({ goal: 1 });
    t.send('b', { type: 'race.leave' });
    expect(t.room.size).toBe(2);
    const out = t.send('a', { type: 'race.answer', correct: true });
    expect(one(out, 'a', 'race.ended').standings).toHaveLength(2);
    expect(to(out, 'b', 'race.ended')).toHaveLength(0);
    expect(t.room.empty).toBe(false);
  });

  it('snapshot and restore keep the room going', () => {
    const t = racing({ goal: 50 }, ['geo']);
    t.send('a', { type: 'race.answer', correct: true });
    const copy = restoreRoom(t.room.snapshot());
    expect(copy.players()).toEqual(t.room.players());
    const out = copy.handle('b', { type: 'race.answer', correct: true }, t.clock.now);
    expect(to(out, 'b', 'race.card')).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(t.room.snapshot()))).toEqual(t.room.snapshot());
  });

  it('room.state "you" is per player (hands stay private)', () => {
    const t = racing({ goal: 50 }, ['geo']);
    const out = t.send('a', { type: 'race.answer', correct: true });
    expect(one(out, 'a', 'race.state').you.hand).toHaveLength(1);
    expect(one(out, 'b', 'race.state').you.hand).toHaveLength(0);
    expect(one(out, 'b', 'race.state').players[0]?.hand).toBe(1);
  });
});

describe('createRoom', () => {
  it('real tokens are long and random', () => {
    const room = createRoom(CODE);
    const out = room.handle(
      'a',
      {
        type: 'race.join',
        protocol: 'race/1',
        code: CODE,
        name: 'A',
        game: 'none',
        capabilities: [],
      },
      0,
    );
    const welcome = out.find((o) => o.msg.type === 'race.welcome')?.msg as Msg<'race.welcome'>;
    expect(welcome.token).toMatch(/^[0-9a-f]{24}$/);
  });
});
