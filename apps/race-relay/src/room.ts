import { DurableObject } from 'cloudflare:workers';
import {
  createRoom,
  type Outgoing,
  type Room,
  type RoomSnapshot,
  restoreRoom,
} from '@game-learning/core/race';
import { PlayerToRoom, type RaceRulesPatch, type RoomToPlayer } from '@game-learning/protocol/race';
import type { Env } from './index.ts';
import { LIMITS, TokenBucket } from './limits.ts';

/** What the room keeps besides the room module's own state. */
interface Meta {
  code: string;
  createdAt: number;
  /** Counter for connection ids (c1, c2, …). */
  conns: number;
  /** When the last connected player left (the room closes 10 minutes later). */
  emptySince?: number;
  /** When the race ended (the room closes 10 minutes later unless the host starts again). */
  endedAt?: number;
}

/** Kept on each socket, so it survives hibernation. */
interface Attachment {
  conn: string;
}

const encoder = new TextEncoder();

/**
 * One Study race room. Named by its room code; runs the shared room module from
 * `@game-learning/core/race`, so the rules are the same as on a LAN host.
 *
 * Uses the WebSocket Hibernation API: while nobody sends anything the object may be evicted
 * from memory and the sockets stay open. The room state is a plain JSON snapshot in storage,
 * restored on wake. Everything is deleted when the room closes: 2 hours after it was made,
 * 10 minutes after the last player left, or 10 minutes after the race ended.
 */
export class RaceRoom extends DurableObject<Env> {
  private meta: Meta | null = null;
  private room: Room | null = null;
  /** Per-connection message rate (in memory only: a fresh bucket after a wake is fine). */
  private readonly buckets = new Map<string, { bucket: TokenBucket; strikes: number }>();
  /**
   * What is in storage now, so unchanged state is not written again (the free plan allows
   * 100,000 SQLite rows written a day; each put of a key and each setAlarm is one row).
   */
  private stored = { meta: '', room: '', alarm: 0 };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Lets clients keep the connection alive without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get<Meta>('meta')) ?? null;
      const snapshot = await ctx.storage.get<RoomSnapshot>('room');
      if (this.meta && snapshot) this.room = restoreRoom(snapshot);
      this.stored = {
        meta: JSON.stringify(this.meta),
        room: JSON.stringify(snapshot ?? null),
        alarm: (await ctx.storage.getAlarm()) ?? 0,
      };
    });
  }

  /** Called by the Worker for POST /rooms. False when a room with this code already exists. */
  async create(code: string, rules?: RaceRulesPatch, now = Date.now()): Promise<boolean> {
    if (this.meta) return false;
    this.room = createRoom(code, rules);
    // Nobody is connected yet: the room closes if nobody joins within 10 minutes.
    this.meta = { code: this.room.code, createdAt: now, conns: 0, emptySince: now };
    await this.save(now);
    return true;
  }

  /** GET /rooms/<code> with a WebSocket upgrade (the Worker checked the code and the header). */
  override async fetch(_request: Request): Promise<Response> {
    if (!this.meta || !this.room) {
      return Response.json({ error: 'No such room.' }, { status: 404 });
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    const conn = `c${++this.meta.conns}`;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ conn } satisfies Attachment);
    if (this.ctx.getWebSockets().length > LIMITS.maxSockets) {
      this.sendTo(server, { type: 'race.error', code: 'room-full', message: 'The room is full.' });
      server.close(1013, 'room full');
    } else {
      await this.ctx.storage.put('meta', this.meta);
      this.stored.meta = JSON.stringify(this.meta);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    const { conn } = ws.deserializeAttachment() as Attachment;
    if (!this.meta || !this.room) {
      this.sendTo(ws, { type: 'race.error', code: 'room-closed', message: 'The room is closed.' });
      ws.close(1000, 'room closed');
      return;
    }
    if (!this.allowRate(ws, conn, now)) return;
    if (typeof message !== 'string') {
      this.sendTo(ws, error('bad-message', 'Send JSON text.'));
      return;
    }
    if (encoder.encode(message).byteLength > LIMITS.maxMessageBytes) {
      this.sendTo(ws, error('too-big', `Messages are limited to ${LIMITS.maxMessageBytes} bytes.`));
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(message);
    } catch {
      this.sendTo(ws, error('bad-message', 'Send JSON.'));
      return;
    }
    const parsed = PlayerToRoom.safeParse(data);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const type = (data as { type?: unknown } | null)?.type;
      const where = issue?.path.length ? ` (${issue.path.join('.')})` : '';
      this.sendTo(
        ws,
        error(
          'bad-message',
          `Bad ${typeof type === 'string' ? type.slice(0, 40) : 'message'}${where}: ${issue?.message ?? 'invalid'}`,
        ),
      );
      return;
    }
    this.deliver(this.room.handle(conn, parsed.data, now));
    await this.save(now);
  }

  override async webSocketClose(ws: WebSocket, code: number, _reason: string): Promise<void> {
    await this.dropped(ws, code === 1005 || code === 1006 ? 1000 : code);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws, 1011);
  }

  override async alarm(): Promise<void> {
    const now = Date.now();
    const meta = this.meta;
    if (!meta || !this.room) {
      await this.ctx.storage.deleteAll();
      return;
    }
    if (now >= meta.createdAt + LIMITS.roomLifetimeMs) {
      return this.close('The room closed after 2 hours.');
    }
    if (meta.emptySince !== undefined && now >= meta.emptySince + LIMITS.emptyCloseMs) {
      return this.close('The room closed because nobody was in it.');
    }
    if (meta.endedAt !== undefined && now >= meta.endedAt + LIMITS.endedCloseMs) {
      return this.close('The race is over and the room closed.');
    }
    this.deliver(this.room.tick(now));
    await this.save(now);
  }

  private async dropped(ws: WebSocket, code: number): Promise<void> {
    const { conn } = ws.deserializeAttachment() as Attachment;
    this.buckets.delete(conn);
    try {
      ws.close(code, 'bye');
    } catch {
      // Already closed.
    }
    if (!this.meta || !this.room) return;
    const now = Date.now();
    this.deliver(this.room.disconnect(conn, now));
    await this.save(now);
  }

  /** False (and maybe a race.error or a close) when the connection sends too fast. */
  private allowRate(ws: WebSocket, conn: string, now: number): boolean {
    let entry = this.buckets.get(conn);
    if (!entry) {
      entry = { bucket: new TokenBucket(LIMITS.burst, LIMITS.perSecond, now), strikes: 0 };
      this.buckets.set(conn, entry);
    }
    if (entry.bucket.take(now)) {
      entry.strikes = 0;
      return true;
    }
    entry.strikes++;
    // One error per burst, so a flood does not turn into a flood of errors.
    if (entry.strikes === 1)
      this.sendTo(ws, error('rate-limited', 'Too many messages. Slow down.'));
    if (entry.strikes >= LIMITS.strikesBeforeClose) ws.close(1008, 'too many messages');
    return false;
  }

  private deliver(out: Outgoing[]): void {
    if (out.length === 0) return;
    const sockets = new Map<string, WebSocket>();
    for (const ws of this.ctx.getWebSockets()) {
      sockets.set((ws.deserializeAttachment() as Attachment).conn, ws);
    }
    for (const { to, msg } of out) {
      const ws = sockets.get(to);
      if (ws) this.sendTo(ws, msg);
    }
  }

  private sendTo(ws: WebSocket, msg: RoomToPlayer): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // The socket is closing; the room hears about it in webSocketClose.
    }
  }

  /** Track empty/ended, store the state and set the next alarm. */
  private async save(now: number): Promise<void> {
    const meta = this.meta;
    const room = this.room;
    if (!meta || !room) return;
    if (room.empty) meta.emptySince ??= now;
    else delete meta.emptySince;
    if (room.phase === 'ended') meta.endedAt ??= now;
    else delete meta.endedAt;

    const times = [meta.createdAt + LIMITS.roomLifetimeMs];
    const deadline = room.nextDeadline();
    if (deadline !== undefined) times.push(deadline);
    if (meta.emptySince !== undefined) times.push(meta.emptySince + LIMITS.emptyCloseMs);
    if (meta.endedAt !== undefined) times.push(meta.endedAt + LIMITS.endedCloseMs);
    const changed: Record<string, unknown> = {};
    const metaJson = JSON.stringify(meta);
    if (metaJson !== this.stored.meta) changed.meta = meta;
    const snapshot = room.snapshot();
    const roomJson = JSON.stringify(snapshot);
    if (roomJson !== this.stored.room) changed.room = snapshot;
    if (Object.keys(changed).length > 0) {
      await this.ctx.storage.put(changed);
      this.stored.meta = metaJson;
      this.stored.room = roomJson;
    }
    const alarm = Math.max(now + 1, Math.min(...times));
    if (alarm !== this.stored.alarm || this.stored.alarm <= now) {
      await this.ctx.storage.setAlarm(alarm);
      this.stored.alarm = alarm;
    }
  }

  /** Tell everyone, close every socket and forget the room (no data kept). */
  private async close(message: string): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      this.sendTo(ws, error('room-closed', message));
      try {
        ws.close(1000, 'room closed');
      } catch {
        // Already closed.
      }
    }
    this.meta = null;
    this.room = null;
    this.buckets.clear();
    this.stored = { meta: '', room: '', alarm: 0 };
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}

function error(code: string, message: string): RoomToPlayer {
  return { type: 'race.error', code, message };
}
