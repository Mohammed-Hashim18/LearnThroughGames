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
  received: HubToGame[];
  close(): void;
}

/** Connects a scripted fake game to a hub (used in tests and as a reference for integration authors). */
export async function connectGame(
  port: number,
  token: string,
  effects: string[] = [],
): Promise<SimulatedGame> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/`);
  const received: HubToGame[] = [];
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.on('message', (raw) => {
    const message = JSON.parse(String(raw)) as HubToGame;
    received.push(message);
    if (message.type === 'effect') {
      socket.send(
        JSON.stringify({ type: 'effect.result', effectId: message.id, status: 'applied' }),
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
      capabilities: { events: ['player.died'], effects },
    }),
  );
  return {
    received,
    die() {
      socket.send(
        JSON.stringify({
          type: 'event',
          id: crypto.randomUUID(),
          name: 'player.died',
          at: new Date().toISOString(),
        }),
      );
    },
    close() {
      socket.close();
    },
  };
}
