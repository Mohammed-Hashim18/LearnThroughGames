import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createHub } from './create.ts';

/**
 * The Terraria mod (integrations/terraria) through the real hub: it announces its own effects, so
 * a right answer pays in silver coins, life and Ironskin, and never in Geo or Hollow Knight soul.
 * The hello below is the one HubConnection.Hello builds in C#.
 */
const terrariaHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  integration: { id: 'terraria', name: 'Terraria mod (tModLoader)', version: '0.1.0' },
  game: { id: 'terraria', name: 'Terraria' },
  capabilities: {
    events: [
      'play.started',
      'play.stopped',
      'player.died',
      'player.rested',
      'area.entered',
      'boss.started',
      'boss.ended',
      'npc.talked',
    ],
    effects: [
      'terraria:coins',
      'terraria:heal',
      'terraria:ironskin',
      'terraria:regeneration',
      'message.show',
    ],
    surface: {
      kind: 'in-game',
      input: ['keyboard', 'mouse'],
      audio: false,
      questionKinds: ['multiple-choice', 'true-false'],
      languages: [
        'en',
        'fr',
        'de',
        'es',
        'it',
        'pt',
        'pl',
        'nl',
        'tr',
        'id',
        'ms',
        'sw',
        'ru',
        'uk',
      ],
    },
    settingsMenu: true,
    companion: true,
  },
};

let stop: (() => Promise<void>) | undefined;
let previousHome: string | undefined;

beforeEach(() => {
  previousHome = process.env.GAME_LEARNING_HOME;
  process.env.GAME_LEARNING_HOME = mkdtempSync(join(tmpdir(), 'gl-terraria-home-'));
});
afterEach(async () => {
  await stop?.();
  stop = undefined;
  if (previousHome === undefined) delete process.env.GAME_LEARNING_HOME;
  else process.env.GAME_LEARNING_HOME = previousHome;
});

function onePack(language = 'en'): string {
  const dir = mkdtempSync(join(tmpdir(), 'gl-terraria-pack-'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'pack.json'),
    JSON.stringify({
      formatVersion: 1,
      id: 'terraria-test',
      title: 'Test',
      language,
      subject: 'science',
      audience: {},
      source: { title: 'test' },
      units: [{ id: 'u1', title: 'U', lessons: [{ id: 'u1-l1', title: 'L', pages: [1, 1] }] }],
    }),
  );
  writeFileSync(
    join(dir, 'questions.json'),
    JSON.stringify([
      {
        id: 'u1-l1-q01',
        type: 'true-false',
        factIds: ['u1-l1-f01'],
        prompt: 'The Sun is a star.',
        answer: true,
        explanation: 'Yes.',
        difficulty: 1,
      },
    ]),
  );
  return dir;
}

async function connect(port: number, token: string, hello: Record<string, unknown>) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/`);
  const inbox: Record<string, unknown>[] = [];
  socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.send(JSON.stringify({ ...hello, token }));
  const next = async (type: string) => {
    for (let i = 0; i < 200; i++) {
      const index = inbox.findIndex((m) => m.type === type);
      if (index >= 0) return inbox.splice(index, 1)[0] as Record<string, unknown>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`no "${type}" message`);
  };
  return {
    inbox,
    next,
    send: (m: unknown) => socket.send(JSON.stringify(m)),
    close: () => socket.close(),
  };
}

describe('Terraria through the hub', () => {
  it('a right answer after a death pays silver coins, life and Ironskin (no Geo, no soul)', async () => {
    const running = await createHub({
      packDir: onePack(),
      port: 0,
      discoveryPath: false,
      cooldownSeconds: 0,
      currencyReward: 50,
    });
    const { hub } = running;
    stop = () => hub.stop();
    const game = await connect(hub.port, hub.token, terrariaHello);
    await game.next('welcome');
    const client = await connect(hub.port, hub.token, {
      type: 'hello',
      protocol: '1',
      role: 'client',
      client: { id: 'ui', name: 'UI', version: '0' },
    });
    await client.next('welcome');

    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    const challenge = await client.next('challenge');
    const offered = (challenge.offer as { name: string; amount: number }[]).map((o) => [
      o.name,
      o.amount,
    ]);
    expect(offered).toEqual([
      ['xp', 10],
      ['terraria:coins', 50],
      ['terraria:heal', 40],
      ['terraria:ironskin', 20],
    ]);

    client.send({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: true },
    });
    expect(await client.next('feedback')).toMatchObject({ correct: true });
    const effects = [
      await game.next('effect'),
      await game.next('effect'),
      await game.next('effect'),
    ];
    expect(effects.map((e) => [e.name, (e.params as { amount: number }).amount])).toEqual([
      ['terraria:coins', 50],
      ['terraria:heal', 40],
      ['terraria:ironskin', 20],
    ]);

    // The mod held the coins until the respawn, then applied them.
    game.send({ type: 'effect.result', effectId: effects[0]?.id, status: 'applied' });
    expect(await client.next('reward')).toMatchObject({
      name: 'terraria:coins',
      amount: 50,
      status: 'applied',
    });
    game.close();
    client.close();
  });

  it('the card in the game gets English questions and answers them itself', async () => {
    const running = await createHub({
      packDir: onePack('en'),
      port: 0,
      discoveryPath: false,
      cooldownSeconds: 0,
    });
    stop = () => running.hub.stop();
    const game = await connect(running.hub.port, running.hub.token, terrariaHello);
    await game.next('welcome');
    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    const challenge = await game.next('challenge');
    game.send({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: true },
    });
    expect(await game.next('feedback')).toMatchObject({ correct: true });
    game.close();
  });

  it('an Arabic pack: the card stays on the overlay, the game gets the question for its companion', async () => {
    const running = await createHub({
      packDir: onePack('ar'),
      port: 0,
      discoveryPath: false,
      cooldownSeconds: 0,
    });
    stop = () => running.hub.stop();
    const game = await connect(running.hub.port, running.hub.token, terrariaHello);
    await game.next('welcome');
    const client = await connect(running.hub.port, running.hub.token, {
      type: 'hello',
      protocol: '1',
      role: 'client',
      client: { id: 'ui', name: 'UI', version: '0' },
    });
    await client.next('welcome');
    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    const shown = (await client.next('challenge')) as { id: string };
    // Terraria's font has no Arabic: it does not show the card (the mod skips it), but its
    // companion still thinks during the question.
    expect(await game.next('challenge')).toMatchObject({ id: shown.id });
    game.close();
    client.close();
  });
});
