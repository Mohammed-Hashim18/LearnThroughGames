// A fake game and a terminal client, so anyone can work on the project without owning a game.
//   pnpm --filter @game-learning/simulator start          → fake game: d = die, b = bench,
//        a = new area, s = boss, f = fight (player.busy), c = calm (player.calm), q = quit
//   pnpm --filter @game-learning/simulator start --client → terminal overlay: answer with number keys,
//        l = "Later" (put the question off; 3 times in 10 minutes and the hub backs off)
// It "applies" the Study race effects too (prints them). Two on one PC: give each hub and its
// simulator its own GAME_LEARNING_HOME folder.
import { readFileSync } from 'node:fs';
import { emitKeypressEvents } from 'node:readline';
import { parseArgs } from 'node:util';
import { HubToClient, HubToGame, PROTOCOL_VERSION } from '@game-learning/protocol';
import { Discovery, discoveryFile } from '@game-learning/protocol/discovery';
import WebSocket from 'ws';
import {
  checkEffect,
  describeEffect,
  HOLLOW_KNIGHT_EFFECTS,
  SIMULATOR_EFFECTS,
  SIMULATOR_EVENTS,
} from './game.ts';

const { values } = parseArgs({
  allowPositionals: true,
  options: { client: { type: 'boolean', default: false } },
});
const discovery = Discovery.parse(JSON.parse(readFileSync(discoveryFile(), 'utf8')));
const socket = new WebSocket(`ws://127.0.0.1:${discovery.port}/`);
const send = (message: unknown) => socket.send(JSON.stringify(message));

socket.on('open', () => {
  if (values.client) {
    send({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      role: 'client',
      token: discovery.token,
      client: { id: 'terminal', name: 'Terminal client', version: '0.0.0' },
    });
  } else {
    send({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      role: 'game',
      token: discovery.token,
      integration: { id: 'simulator', name: 'Simulator', version: '0.0.0' },
      game: { id: 'simulator', name: 'Simulated game' },
      // It reports calm moments (f / c) and pretends to be Hollow Knight for rewards, so the
      // calm-moment timing and every moment's reward can be tried by hand.
      capabilities: {
        events: [...SIMULATOR_EVENTS, 'boss.ended', 'player.calm', 'player.busy'],
        effects: [...new Set([...HOLLOW_KNIGHT_EFFECTS, ...SIMULATOR_EFFECTS])],
      },
    });
  }
});
socket.on('close', (code, reason) => {
  console.log(`disconnected (${code} ${reason})`);
  process.exit(0);
});

let currentChallenge: Extract<HubToClient, { type: 'challenge' }> | undefined;
let calm = true;

socket.on('message', (raw) => {
  const data: unknown = JSON.parse(String(raw));
  if (values.client) {
    const message = HubToClient.parse(data);
    if (message.type === 'challenge') {
      currentChallenge = message;
      console.log(`\n❓ (${message.reason}) ${message.view.prompt}`);
      if (message.view.kind === 'multiple-choice') {
        for (const [i, c] of message.view.choices.entries()) console.log(`   ${i + 1}) ${c}`);
      } else {
        console.log('   1) صح / true   2) خطأ / false');
      }
      console.log(`   reward: ${message.offer.map((o) => `${o.amount} ${o.name}`).join(' + ')}`);
    } else if (message.type === 'feedback') {
      console.log(`${message.correct ? '✅' : '❌'} ${message.explanation}`);
    } else if (message.type === 'notice') {
      console.log(
        `💬 companion: ${message.kind === 'back-off' ? "I'll give you some space." : message.kind}`,
      );
    } else if (message.type === 'reward') {
      console.log(
        `🎁 ${message.amount} ${message.name}: ${message.status}${message.line ? ` (${message.line})` : ''}`,
      );
    } else if (message.type === 'state') {
      console.log(
        `state: xp ${message.xp}, streak ${message.streak}, games: ${message.games.map((g) => g.gameName).join(', ') || 'none'}`,
      );
    } else {
      console.log(message);
    }
  } else {
    const message = HubToGame.parse(data);
    if (message.type === 'effect') {
      // A real game would apply it; the simulator prints it, checks a reward's params and confirms.
      console.log(describeEffect(message.name, message.params));
      const problem = HOLLOW_KNIGHT_EFFECTS.includes(message.name)
        ? checkEffect(message.name, message.params)
        : undefined;
      send({
        type: 'effect.result',
        effectId: message.id,
        status: problem ? 'failed' : 'applied',
        ...(problem ? { message: problem } : {}),
      });
    } else {
      console.log(message);
    }
  }
});

const KEYS: Record<string, string> = {
  d: 'player.died',
  b: 'player.rested',
  a: 'area.entered',
  s: 'boss.started',
  o: 'boss.started',
  e: 'boss.ended',
  f: 'player.busy',
  c: 'player.calm',
};

emitKeypressEvents(process.stdin);
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.on('keypress', (_text: string, key: { name?: string; ctrl?: boolean }) => {
  if (key.name === 'q' || (key.ctrl && key.name === 'c')) process.exit(0);
  if (values.client) {
    if (key.name === 'l' && currentChallenge) {
      send({ type: 'dismiss', challengeId: currentChallenge.id });
      console.log('later');
      currentChallenge = undefined;
      return;
    }
    const n = Number(key.name);
    if (!currentChallenge || !Number.isInteger(n) || n < 1) return;
    const answer =
      currentChallenge.view.kind === 'multiple-choice'
        ? { kind: 'choice', index: n - 1 }
        : { kind: 'boolean', value: n === 1 };
    send({ type: 'answer', challengeId: currentChallenge.id, answer });
    currentChallenge = undefined;
    return;
  }
  const name = KEYS[key.name ?? ''];
  if (!name) return;
  if (name === 'player.calm' || name === 'player.busy') calm = name === 'player.calm';
  send({
    type: 'event',
    id: crypto.randomUUID(),
    name,
    at: new Date().toISOString(),
    ...(name === 'player.busy' ? { data: { reason: 'fight' } } : {}),
  });
  console.log(`sent ${name}${calm ? '' : ' (busy: timer and new-area questions wait)'}`);
});
console.log(
  values.client
    ? 'terminal client: answer with 1-4, l = later, q quits'
    : 'simulator: d = die, b = bench, a = new area, s = boss, e = boss ends, f = fight (busy), c = calm, q = quit',
);
