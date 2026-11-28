import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
  SELF,
} from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRoomCode } from '../src/codes.ts';
import { BASE, type Client, connect, join, makeRoom, roomStub } from './helpers.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Two players in a room that started racing. */
async function racingPair(rules: Record<string, unknown>, caps: string[] = []) {
  const { code } = await makeRoom({ rules });
  const sara = await connect(code);
  join(sara, code, 'Sara', caps);
  const saraWelcome = await sara.next('race.welcome');
  const omar = await connect(code);
  join(omar, code, 'Omar', caps);
  const omarWelcome = await omar.next('race.welcome');
  omar.send({ type: 'race.ready', ready: true });
  await stateWhere(sara, (s) => (s.players as { ready: boolean }[])[1]?.ready === true);
  sara.send({ type: 'race.start' });
  await stateWhere(sara, (s) => s.phase === 'racing');
  await stateWhere(omar, (s) => s.phase === 'racing');
  sara.clear();
  omar.clear();
  return { code, sara, omar, saraId: saraWelcome.playerId, omarId: omarWelcome.playerId };
}

/** Wait for a race.state that matches (states come after most moves). */
function stateWhere(client: Client, check: (s: Record<string, unknown>) => boolean) {
  return client.until('race.state', check);
}

describe('HTTP', () => {
  it('answers /health', async () => {
    const res = await SELF.fetch(`${BASE}/health`);
    expect(await res.json()).toEqual({ ok: true, protocol: 'race/1' });
  });

  it('creates a room with a 6-character code without look-alikes', async () => {
    const { status, code } = await makeRoom();
    expect(status).toBe(201);
    expect(code).toMatch(/^[ACDEFGHJKMNPQRTUVWXY34679]{6}$/);
  });

  it('refuses a second room with the same code', async () => {
    const { code } = await makeRoom();
    expect(await roomStub(code).create(code)).toBe(false);
  });

  it('refuses bad rules and bad JSON', async () => {
    expect((await makeRoom({ rules: { goal: 0 } })).status).toBe(400);
    expect((await makeRoom('{nope')).status).toBe(400);
    expect((await makeRoom('x'.repeat(5000))).status).toBe(413);
  });

  it('needs a WebSocket upgrade and a room that exists', async () => {
    const { code } = await makeRoom();
    expect((await SELF.fetch(`${BASE}/rooms/${code}`)).status).toBe(426);
    const missing = await SELF.fetch(`${BASE}/rooms/${newRoomCode()}`, {
      headers: { upgrade: 'websocket' },
    });
    expect(missing.status).toBe(404);
    const bad = await SELF.fetch(`${BASE}/rooms/OOOOOO`, { headers: { upgrade: 'websocket' } });
    expect(bad.status).toBe(404);
    expect((await SELF.fetch(`${BASE}/nope`)).status).toBe(404);
  });

  it('accepts a lower-case code with a dash', async () => {
    const { code } = await makeRoom();
    const client = await connect(`${code.slice(0, 3).toLowerCase()}-${code.slice(3)}`);
    join(client, code, 'Sara');
    expect((await client.next('race.welcome')).host).toBe(true);
  });

  it('refuses browser pages that are not allowed; CORS for allowed ones', async () => {
    const evil = await SELF.fetch(`${BASE}/rooms`, {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    });
    expect(evil.status).toBe(403);
    const ok = await SELF.fetch(`${BASE}/rooms`, {
      method: 'POST',
      headers: { origin: 'https://ok.example' },
    });
    expect(ok.status).toBe(201);
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://ok.example');
    const preflight = await SELF.fetch(`${BASE}/rooms`, {
      method: 'OPTIONS',
      headers: { origin: 'https://ok.example' },
    });
    expect(preflight.status).toBe(204);
    const { code } = await makeRoom();
    const socket = await SELF.fetch(`${BASE}/rooms/${code}`, {
      headers: { upgrade: 'websocket', origin: 'https://evil.example' },
    });
    expect(socket.status).toBe(403);
  });

  it('limits room creation per IP address', async () => {
    for (let i = 0; i < 10; i++)
      expect((await makeRoom(undefined, '198.51.100.7')).status).toBe(201);
    const refused = await makeRoom(undefined, '198.51.100.7');
    expect(refused.status).toBe(429);
    expect((await makeRoom(undefined, '198.51.100.8')).status).toBe(201);
  });
});

describe('a race over the relay', () => {
  it('runs the full flow: join, ready, start, answer, card, sabotage, defend, apply, end', async () => {
    const caps = ['hollow-knight:darkness'];
    const { code } = await makeRoom({ rules: { goal: 2, cards: ['darkness'] } });

    const sara = await connect(code);
    join(sara, code, 'Sara', caps);
    const welcome = await sara.next('race.welcome');
    expect(welcome).toMatchObject({ playerId: expect.any(String), host: true });
    expect(welcome.token.length).toBeGreaterThan(10);

    const omar = await connect(code);
    join(omar, code, '  Omar  ', caps);
    const omarWelcome = await omar.next('race.welcome');
    expect(omarWelcome.host).toBe(false);
    const lobby = await stateWhere(sara, (s) => (s.players as unknown[]).length === 2);
    expect(lobby.phase).toBe('lobby');
    expect((lobby.players as { name: string }[]).map((p) => p.name)).toEqual(['Sara', 'Omar']);

    // Only the host starts, and only when everyone is ready.
    omar.send({ type: 'race.start' });
    expect((await omar.next('race.error')).code).toBe('not-host');
    sara.send({ type: 'race.start' });
    expect((await sara.next('race.error')).code).toBe('not-ready');
    omar.send({ type: 'race.ready', ready: true });
    await stateWhere(sara, (s) => (s.players as { ready: boolean }[])[1]?.ready === true);
    sara.send({ type: 'race.start' });
    await stateWhere(sara, (s) => s.phase === 'racing');
    await stateWhere(omar, (s) => s.phase === 'racing');

    // A right answer gives a card.
    sara.send({ type: 'race.answer', correct: true });
    const dealt = await sara.next('race.card');
    expect(dealt).toMatchObject({ reason: 'answer', card: { kind: 'darkness' } });

    // Sabotage → the target gets a defend question.
    sara.send({ type: 'race.play', card: dealt.card.id });
    const attack = await omar.next('race.attack');
    expect(attack).toMatchObject({
      from: welcome.playerId,
      card: { kind: 'darkness' },
      defendSeconds: 10,
    });
    expect(await sara.until('race.event', (e) => e.kind === 'played')).toMatchObject({
      card: 'darkness',
    });

    // A wrong defend answer → the target's game applies it.
    omar.send({ type: 'race.defend', attackId: attack.attackId, correct: false });
    const apply = await omar.next('race.apply');
    expect(apply).toMatchObject({
      attackId: attack.attackId,
      effect: { name: 'hollow-knight:darkness', params: { seconds: 10 } },
    });
    omar.send({ type: 'race.effect', attackId: attack.attackId, status: 'applied' });
    expect(await sara.until('race.event', (e) => e.kind === 'applied')).toMatchObject({
      from: welcome.playerId,
      to: omarWelcome.playerId,
    });

    // The goal ends the race.
    sara.send({ type: 'race.answer', correct: true });
    const ended = await omar.next('race.ended');
    expect(ended.winner).toBe(welcome.playerId);
    expect(ended.standings[0]).toMatchObject({ name: 'Sara', right: 2, cardsPlayed: 1 });
    expect(ended.standings[1]).toMatchObject({ name: 'Omar', right: 0 });
  });

  it('a right defend answer cancels the sabotage', async () => {
    const { sara, omar } = await racingPair({ cards: ['soul-drain'] });
    sara.send({ type: 'race.answer', correct: true });
    const { card } = await sara.next('race.card');
    sara.send({ type: 'race.play', card: card.id });
    const attack = await omar.next('race.attack');
    omar.send({ type: 'race.defend', attackId: attack.attackId, correct: true });
    await omar.until('race.event', (e) => e.kind === 'defended');
    expect(omar.inbox.some((m) => m.type === 'race.apply')).toBe(false);
  });

  it('a boost goes to the player’s own game', async () => {
    const { sara } = await racingPair({ cards: ['geo'] }, ['currency.grant']);
    sara.send({ type: 'race.answer', correct: true });
    const { card } = await sara.next('race.card');
    sara.send({ type: 'race.play', card: card.id });
    const apply = await sara.next('race.apply');
    expect(apply).toMatchObject({
      boostId: expect.any(String),
      effect: { name: 'currency.grant' },
    });
  });

  it('the alarm times out a defend question', async () => {
    const { code, sara, omar } = await racingPair({ cards: ['darkness'] }, [
      'hollow-knight:darkness',
    ]);
    sara.send({ type: 'race.answer', correct: true });
    const { card } = await sara.next('race.card');
    sara.send({ type: 'race.play', card: card.id });
    await omar.next('race.attack');
    const later = Date.now() + 14_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect((await omar.next('race.apply')).effect.name).toBe('hollow-knight:darkness');
  });

  it('keeps the room and the sockets through hibernation', async () => {
    const { code, sara, omar } = await racingPair({ goal: 2 });
    sara.send({ type: 'race.answer', correct: true });
    await sara.next('race.card');
    await stateWhere(omar, (s) => (s.players as { right: number }[])[0]?.right === 1);
    // Throw away the object's memory, as Cloudflare does when nobody sends anything.
    await evictDurableObject(roomStub(code));
    sara.send({ type: 'race.answer', correct: true });
    const ended = await omar.next('race.ended');
    expect(ended.standings[0]).toMatchObject({ name: 'Sara', right: 2 });
  });

  it('closes after 10 minutes empty and keeps nothing', async () => {
    const { code } = await makeRoom();
    const sara = await connect(code);
    join(sara, code, 'Sara');
    await sara.next('race.welcome');
    sara.ws.close(1000, 'bye');
    await new Promise((r) => setTimeout(r, 100));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60_000);
    await runDurableObjectAlarm(roomStub(code));
    await runInDurableObject(roomStub(code), async (_instance, state) => {
      expect([...(await state.storage.list()).keys()]).toEqual([]);
    });
    vi.restoreAllMocks();
    const gone = await SELF.fetch(`${BASE}/rooms/${code}`, { headers: { upgrade: 'websocket' } });
    expect(gone.status).toBe(404);
  });

  it('closes after 2 hours even with players in it', async () => {
    const { code, sara, omar } = await racingPair({ timeLimitMinutes: 0 });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 60 * 60_000 + 1000);
    await runDurableObjectAlarm(roomStub(code));
    expect((await sara.next('race.error')).code).toBe('room-closed');
    expect((await omar.next('race.error')).code).toBe('room-closed');
    expect((await sara.closed).code).toBe(1000);
  });
});

describe('limits', () => {
  it('sends race.error for bad input', async () => {
    const { code } = await makeRoom();
    const client = await connect(code);
    client.send('not json');
    expect(await client.next('race.error')).toMatchObject({ code: 'bad-message' });
    client.send({ type: 'race.nope' });
    expect(await client.next('race.error')).toMatchObject({ code: 'bad-message' });
    client.send({ type: 'race.ready', ready: true });
    expect(await client.next('race.error')).toMatchObject({ code: 'not-joined' });
    client.ws.send(new Uint8Array([1, 2, 3]));
    expect(await client.next('race.error')).toMatchObject({ code: 'bad-message' });
    client.send({ type: 'race.answer', correct: true, pad: 'x'.repeat(5000) });
    expect(await client.next('race.error')).toMatchObject({ code: 'too-big' });
  });

  it('trims names and keeps them 1–20 characters', async () => {
    const { code } = await makeRoom();
    const client = await connect(code);
    join(client, code, '   ');
    expect((await client.next('race.error')).code).toBe('bad-message');
    join(client, code, 'x'.repeat(21));
    expect((await client.next('race.error')).message).toContain('name');
    join(client, code, `  ${'y'.repeat(20)}  `);
    await client.next('race.welcome');
    const state = await client.next('race.state');
    expect((state.players as { name: string }[])[0]?.name).toBe('y'.repeat(20));
  });

  it('holds at most 4 players', async () => {
    const { code } = await makeRoom();
    for (const name of ['A1', 'B2', 'C3', 'D4']) {
      const client = await connect(code);
      join(client, code, name);
      await client.next('race.welcome');
    }
    const fifth = await connect(code);
    join(fifth, code, 'E5');
    expect((await fifth.next('race.error')).code).toBe('room-full');
  });

  it('holds at most 8 sockets', async () => {
    const { code } = await makeRoom();
    for (let i = 0; i < 8; i++) await connect(code);
    const extra = await connect(code);
    expect((await extra.next('race.error')).code).toBe('room-full');
    expect((await extra.closed).code).toBe(1013);
  });

  it('rate-limits each connection and closes a flood', async () => {
    const { code } = await makeRoom();
    const client = await connect(code);
    for (let i = 0; i < 30; i++) client.send({ type: 'race.ready', ready: true });
    expect((await client.next('race.error')).code).toBe('not-joined');
    const limited = await (async () => {
      for (;;) {
        const e = await client.next('race.error');
        if (e.code !== 'not-joined') return e;
      }
    })();
    expect(limited.code).toBe('rate-limited');
    for (let i = 0; i < 40; i++) client.send({ type: 'race.ready', ready: true });
    expect((await client.closed).code).toBe(1008);
  });
});
