import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Question } from '@game-learning/content';
import { DeathRecovery, Engine, MemoryProgressStore } from '@game-learning/core';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { isPrivate, PhoneGateway } from './phone-gateway.ts';
import { Hub } from './server.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'Bones are hard.',
    answer: true,
    explanation: '',
    difficulty: 1,
  },
];

let cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function setup(options: { log?: (message: string) => void; now?: () => number } = {}) {
  const { log, now } = options;
  const audioDir = mkdtempSync(join(tmpdir(), 'gl-phone-audio-'));
  writeFileSync(join(audioDir, 'q1.wav'), 'RIFF');
  const engine = new Engine({
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: { xpForCorrect: 10, effects: [] },
    // The hub is created below; questions are only asked after it started.
    audioUrl: (id) => hub.audioUrl(id),
  });
  const hub: Hub = new Hub({
    engine,
    port: 0,
    discoveryPath: false,
    audioDir,
    tickMs: 0,
    ...(log ? { log } : {}),
  });
  await hub.start();
  const gateway = new PhoneGateway({
    hub,
    port: 0,
    host: '127.0.0.1',
    devicesFile: false,
    ...(now ? { now } : {}),
  });
  await gateway.start();
  cleanup.push(
    () => hub.stop(),
    () => gateway.stop(),
  );
  const base = `http://127.0.0.1:${gateway.port}`;
  return { hub, gateway, base };
}

async function pair(base: string, code: string) {
  return fetch(`${base}/pair`, { method: 'POST', body: JSON.stringify({ code, name: 'Test' }) });
}

function phone(base: string, token: string, role = 'client') {
  const socket = new WebSocket(base.replace('http', 'ws'));
  const inbox: Record<string, unknown>[] = [];
  let closed: number | undefined;
  socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
  socket.on('close', (code) => {
    closed = code;
  });
  socket.on('open', () =>
    socket.send(
      JSON.stringify({
        type: 'hello',
        protocol: '1',
        role,
        token,
        client: { id: 'phone', name: 'Phone', version: '1' },
        integration: { id: 'x', name: 'x', version: '1' },
        game: { id: 'x', name: 'x' },
        capabilities: { events: [], effects: [] },
      }),
    ),
  );
  const next = async (type: string) => {
    for (let i = 0; i < 100; i++) {
      const found = inbox.find((m) => m.type === type);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`no ${type}`);
  };
  const closedWith = async () => {
    for (let i = 0; i < 100 && closed === undefined; i++)
      await new Promise((r) => setTimeout(r, 10));
    return closed;
  };
  cleanup.push(async () => socket.close());
  return { socket, next, closedWith };
}

describe('PhoneGateway', () => {
  it('serves the page, pairs once with a code, and connects the phone as a screen', async () => {
    const { gateway, base, hub } = await setup();
    expect((await fetch(`${base}/phone`)).status).toBe(200);
    const code = gateway.newPairingCode();
    const first = await pair(base, code);
    expect(first.status).toBe(200);
    const { token } = (await first.json()) as { token: string };
    expect((await pair(base, code)).status).toBe(403); // one time only
    expect(token).not.toBe(hub.token);

    const p = phone(base, token);
    await p.next('welcome');
    await p.next('state');
  });

  it('gives phones their own audio links, never the hub token', async () => {
    const { gateway, base, hub } = await setup();
    const { token } = (await (await pair(base, gateway.newPairingCode())).json()) as {
      token: string;
    };
    const p = phone(base, token);
    await p.next('welcome');

    // A game dies on the PC: the phone gets the question.
    const game = new WebSocket(`ws://127.0.0.1:${hub.port}/`);
    cleanup.push(async () => game.close());
    await new Promise((r) => game.on('open', r));
    game.send(
      JSON.stringify({
        type: 'hello',
        protocol: '1',
        role: 'game',
        token: hub.token,
        integration: { id: 'g', name: 'G', version: '1' },
        game: { id: 'g', name: 'G' },
        capabilities: { events: ['player.died'], effects: [] },
      }),
    );
    await new Promise((r) => setTimeout(r, 50));
    game.send(
      JSON.stringify({
        type: 'event',
        id: 'e1',
        name: 'player.died',
        at: new Date().toISOString(),
      }),
    );
    const challenge = (await p.next('challenge')) as { audioUrl?: string };
    expect(challenge.audioUrl).toBe(`/audio/q1.wav?token=${token}`);
    expect(JSON.stringify(challenge)).not.toContain(hub.token);
    expect((await fetch(`${base}${challenge.audioUrl}`)).status).toBe(200);
    expect((await fetch(`${base}/audio/q1.wav?token=${hub.token}`)).status).toBe(403);
  });

  it("never takes the companion's bonus from a phone (live voice on this PC only)", async () => {
    const logs: string[] = [];
    const { gateway, base } = await setup({ log: (m) => logs.push(m) });
    const response = await pair(base, gateway.newPairingCode());
    const { token } = (await response.json()) as { token: string };
    const p = phone(base, token);
    await p.next('welcome');
    p.socket.send(JSON.stringify({ type: 'companion.bonus', size: 'big', reason: 'please' }));
    for (let i = 0; i < 100 && !logs.some((l) => l.includes('bonus')); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(logs.some((l) => l.includes('companion bonus refused'))).toBe(true);
  });

  it('refuses unknown tokens and phones that say they are a game', async () => {
    const { gateway, base } = await setup();
    expect(await phone(base, 'nope').closedWith()).toBe(4001);
    const { token } = (await (await pair(base, gateway.newPairingCode())).json()) as {
      token: string;
    };
    expect(await phone(base, token, 'game').closedWith()).toBe(4001);
  });

  it('forgets a phone not used for 30 days; one that connects stays', async () => {
    let now = Date.parse('2026-11-01T10:00:00Z');
    const day = 24 * 60 * 60_000;
    const { gateway, base } = await setup({ now: () => now });
    const used = (await (await pair(base, gateway.newPairingCode())).json()) as { token: string };
    await (await pair(base, gateway.newPairingCode())).json(); // paired, never used again
    expect(gateway.pairedPhones).toBe(2);
    now += 20 * day;
    const p = phone(base, used.token);
    await p.next('welcome');
    now += 20 * day; // 40 days after pairing, 20 after the first phone connected
    expect(gateway.pairedPhones).toBe(1);
    now += 31 * day;
    expect(gateway.pairedPhones).toBe(0);
    const late = phone(base, used.token);
    expect(await late.closedWith()).toBe(4001);
  });

  it('forgets phones', async () => {
    const { gateway, base } = await setup();
    const { token } = (await (await pair(base, gateway.newPairingCode())).json()) as {
      token: string;
    };
    await gateway.forgetAll();
    expect(await phone(base, token).closedWith()).toBe(4001);
  });
});

describe('isPrivate', () => {
  it('accepts home networks and this PC, refuses the internet', () => {
    for (const ip of [
      '192.168.1.20',
      '10.0.0.5',
      '172.20.1.1',
      '::ffff:192.168.0.9',
      '127.0.0.1',
    ]) {
      expect(isPrivate(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '172.40.1.1', '100.64.0.1', undefined]) {
      expect(isPrivate(ip), String(ip)).toBe(false);
    }
  });
});
