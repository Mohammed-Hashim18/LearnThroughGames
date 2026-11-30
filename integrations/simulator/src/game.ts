import { type HubToGame, PROTOCOL_VERSION } from '@game-learning/protocol';
import WebSocket from 'ws';

/**
 * Effects the simulator "applies" (prints and confirms): the standard rewards, Hollow Knight's
 * soul, and the Study race sabotages, so two simulators can race on one PC.
 */
export const SIMULATOR_EFFECTS = [
  'currency.grant',
  'health.restore',
  'message.show',
  'hollow-knight:soul.grant',
  'hollow-knight:darkness',
  'hollow-knight:soul.drain',
  'hollow-knight:slow',
];

/** A line for the terminal: what a real game would do with the effect. */
export function describeEffect(name: string, params: Record<string, unknown>): string {
  switch (name) {
    case 'currency.grant':
      return `💰 +${params.amount} Geo`;
    case 'health.restore':
      return `❤️ +${params.amount} mask`;
    case 'hollow-knight:soul.grant':
      return `🔵 +${params.amount} soul`;
    case 'hollow-knight:darkness':
      return `🌑 DARKNESS for ${params.seconds} s (the screen darkens around the Knight)`;
    case 'hollow-knight:soul.drain':
      return `🩸 SOUL DRAIN: -${params.amount} soul`;
    case 'hollow-knight:slow':
      return `🐢 HEAVY FEET for ${params.seconds} s (run speed x${params.factor})`;
    case 'message.show':
      return `💬 ${params.text}`;
    default:
      return `effect ${name} ${JSON.stringify(params)}`;
  }
}

export interface SimulatedGame {
  die(): void;
  /** Sends any event, e.g. "player.busy" / "player.calm" (declare them in `events`). */
  send(name: string, data?: Record<string, unknown>): void;
  received: HubToGame[];
  /** Effects the fake game applied, in order: name and params (e.g. lifeblood { masks: 1 }). */
  applied: { name: string; params: Record<string, unknown> }[];
  close(): void;
}

/**
 * Effects a simulated Hollow Knight can apply: Geo, soul, the shield and Lifeblood. Pass them to
 * connectGame to try the rewards that fit the moment without the game.
 */
export const HOLLOW_KNIGHT_EFFECTS = [
  'currency.grant',
  'hollow-knight:soul.grant',
  'hollow-knight:shield',
  'hollow-knight:lifeblood',
];

/** Events the simulator can send (the moments that have their own rewards, and more). */
export const SIMULATOR_EVENTS = ['player.died', 'player.rested', 'boss.started', 'area.entered'];

/** What the simulator accepts for each effect (like the mod: Lifeblood is 1 to 3 masks). */
export function checkEffect(name: string, params: Record<string, unknown>): string | undefined {
  if (name === 'hollow-knight:lifeblood') {
    const masks = params.masks;
    return typeof masks === 'number' && Number.isInteger(masks) && masks >= 1 && masks <= 3
      ? undefined
      : 'masks must be 1 to 3';
  }
  const amount = params.amount;
  return typeof amount === 'number' && amount > 0 ? undefined : 'amount must be positive';
}

/** Connects a scripted fake game to a hub (used in tests and as a reference for integration authors). */
export async function connectGame(
  port: number,
  token: string,
  effects: string[] = [],
  events: string[] = ['player.died'],
): Promise<SimulatedGame> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/`);
  const received: HubToGame[] = [];
  const applied: SimulatedGame['applied'] = [];
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.on('message', (raw) => {
    const message = JSON.parse(String(raw)) as HubToGame;
    received.push(message);
    if (message.type === 'effect') {
      const problem = checkEffect(message.name, message.params);
      if (!problem) applied.push({ name: message.name, params: message.params });
      socket.send(
        JSON.stringify({
          type: 'effect.result',
          effectId: message.id,
          status: problem ? 'failed' : 'applied',
          ...(problem ? { message: problem } : {}),
        }),
      );
    }
  });
  socket.send(
    JSON.stringify({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      role: 'game',
      token,
      integration: { id: 'simulator', name: 'Simulator', version: '0.0.0' },
      game: { id: 'simulator', name: 'Simulated game' },
      capabilities: { events, effects },
    }),
  );
  const send = (name: string, data?: Record<string, unknown>) =>
    socket.send(
      JSON.stringify({
        type: 'event',
        id: crypto.randomUUID(),
        name,
        at: new Date().toISOString(),
        ...(data ? { data } : {}),
      }),
    );
  return {
    received,
    applied,
    die: () => send('player.died'),
    send,
    close() {
      socket.close();
    },
  };
}
