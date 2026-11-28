import { env, SELF } from 'cloudflare:test';
import type { RoomToPlayer } from '@game-learning/protocol/race';

export const BASE = 'https://relay.test';

/** A different address for each room, so the per-IP limit only bites where a test wants it. */
let ips = 0;

export async function makeRoom(
  body?: unknown,
  ip = `203.0.113.${++ips}`,
): Promise<{ status: number; code: string; json: Record<string, unknown> }> {
  const res = await SELF.fetch(`${BASE}/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, code: String(json.code ?? ''), json };
}

type Msg = RoomToPlayer & Record<string, unknown>;

/** A test player: a WebSocket to the room plus an inbox to wait on. */
export interface Client {
  ws: WebSocket;
  inbox: Msg[];
  closed: Promise<{ code: number; reason: string }>;
  send(msg: unknown): void;
  /** The first unread message of this type (waits for it). */
  next<T extends Msg['type']>(type: T, timeoutMs?: number): Promise<Extract<Msg, { type: T }>>;
  /** The first unread message of this type that matches (skips the others of that type). */
  until<T extends Msg['type']>(
    type: T,
    check: (msg: Extract<Msg, { type: T }>) => boolean,
  ): Promise<Extract<Msg, { type: T }>>;
  /** Drop everything read so far. */
  clear(): void;
}

export async function connect(code: string, headers: Record<string, string> = {}): Promise<Client> {
  const res = await SELF.fetch(`${BASE}/rooms/${code}`, {
    headers: { upgrade: 'websocket', ...headers },
  });
  const ws = res.webSocket;
  if (!ws) throw new Error(`No WebSocket (status ${res.status}): ${await res.text()}`);
  ws.accept();
  const inbox: Msg[] = [];
  let wake: () => void = () => {};
  ws.addEventListener('message', (event) => {
    inbox.push(JSON.parse(String(event.data)) as Msg);
    wake();
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.addEventListener('close', (event) => {
      resolve({ code: event.code, reason: event.reason });
      wake();
    });
  });
  const client: Client = {
    ws,
    inbox,
    closed,
    send: (msg) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)),
    clear: () => {
      inbox.length = 0;
    },
    async until(type, check) {
      for (;;) {
        const msg = await client.next(type);
        if (check(msg)) return msg;
      }
    },
    async next(type, timeoutMs = 5000) {
      const started = Date.now();
      for (;;) {
        const index = inbox.findIndex((m) => m.type === type);
        if (index >= 0) return inbox.splice(index, 1)[0] as never;
        if (Date.now() - started > timeoutMs) {
          throw new Error(`No ${type}; got ${inbox.map((m) => m.type).join(', ') || 'nothing'}`);
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, 50);
        });
      }
    },
  };
  return client;
}

export function join(client: Client, code: string, name: string, capabilities: string[] = []) {
  client.send({
    type: 'race.join',
    protocol: 'race/1',
    code,
    name,
    game: 'simulator',
    capabilities,
  });
}

export function roomStub(code: string) {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}
