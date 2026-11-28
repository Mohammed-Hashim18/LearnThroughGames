# Study race online relay (Cloudflare Worker)

Friends who are not on the same network race through this relay. It is a Cloudflare Worker with **one Durable Object per room**. The Durable Object runs the same pure room module as the LAN host (`@game-learning/core/race`), so the rules are the same everywhere. See [docs/STUDY-RACE.md](../../docs/STUDY-RACE.md).

The relay never sees questions or answers. Each player's hub judges its own answers and only tells the room "right" or "wrong". The room knows names, counts and cards. There are no accounts, and nothing is kept after the room closes.

**Not deployed yet.** The maintainer must approve a deploy (see below).

## Routes

| Route                                         | What it does                                                                                                                                                                              |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                 | `{ ok: true, protocol: "race/1" }`                                                                                                                                                        |
| `POST /rooms` (optional JSON `{ rules }`)     | `201 { code }`. Makes a room with a 6-character code without look-alikes. `rules` is a `race/1` rules patch (the defaults for this room; the host can still change them in `race.start`). |
| `GET /rooms/<code>` with `Upgrade: websocket` | Joins the room's WebSocket. Then speak `race/1` (start with `race.join`). Lower case and dashes in the code are fine. `404` if there is no such room.                                     |

Sending the text `ping` gets `pong` back without waking the room (a cheap keep-alive).

## Limits

| Limit                   | Value                                                                                                                | Where                                      |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Players per room        | 4 (`room-full`)                                                                                                      | room module                                |
| Open sockets per room   | 8 (players plus a few rejoins); more get `room-full` and close `1013`                                                | `src/limits.ts`                            |
| Message size            | 4 KB (`too-big`)                                                                                                     | `src/limits.ts`                            |
| Messages per connection | bursts of 20, then 5 a second (`rate-limited`); a flood of 20 more is closed `1008`                                  | `src/limits.ts`                            |
| Names                   | trimmed, 1 to 20 characters (`bad-message`)                                                                          | `race/1` schema                            |
| Rooms per IP address    | 10 an hour (`429`), counted by a small Durable Object per IP                                                         | `ROOMS_PER_IP_PER_HOUR` in `wrangler.toml` |
| Room lifetime           | closes 2 h after it was made, 10 min after the last player left (or if nobody joins), or 10 min after the race ended | `src/limits.ts`                            |

Every message is checked against the `race/1` zod schemas. A bad one gets `race.error` (`bad-message`) and is dropped. When a room closes, everyone gets `race.error` `room-closed`, the sockets close, and the Durable Object deletes its storage.

**Browsers:** the desktop app connects with Node `ws` and sends no `Origin`. Browsers always send one: requests from pages not listed in `ALLOWED_ORIGINS` (comma list in `wrangler.toml`, empty by default) get `403`, and listed pages get CORS headers on `POST /rooms`.

## How it works

- `src/index.ts`: the Worker. Routes, the Origin check, the per-IP limit, picking a free code (`RaceRoom.create` over RPC refuses a code that is taken).
- `src/room.ts`: `RaceRoom`, the Durable Object. It uses the WebSocket Hibernation API (`ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose`). Each socket's connection id is kept with `serializeAttachment`, so it survives hibernation. The room state is a plain JSON snapshot (`room.snapshot()` / `restoreRoom()`) stored after each change and restored when the object wakes. One alarm covers `room.tick` (defend timeouts, the time limit, at `room.nextDeadline()`) and the closing times.
- `src/limiter.ts`: `CreateLimiter`, one tiny Durable Object per IP with the creation times of the last hour. It deletes itself when they expire.

## Local development

```sh
pnpm install
pnpm --filter @game-learning/race-relay test        # runs inside the real Workers runtime (workerd, via @cloudflare/vitest-plugin)
pnpm --filter @game-learning/race-relay typecheck
pnpm --filter @game-learning/race-relay dev         # wrangler dev on http://localhost:8787
```

With `dev` running:

```sh
curl http://localhost:8787/health
curl -X POST http://localhost:8787/rooms            # {"code":"VDU74C"}
# then connect a race client to ws://localhost:8787/rooms/VDU74C
```

Local dev needs no Cloudflare account. Durable Objects run locally in Miniflare.

## Deploy (maintainer, once approved)

Needs a Cloudflare account (the free plan is enough). From this folder:

```sh
npx wrangler login
pnpm --filter @game-learning/race-relay deploy      # = wrangler deploy; prints https://game-learning-race.<you>.workers.dev
curl https://game-learning-race.<you>.workers.dev/health
```

The first deploy applies migration `v1`, which creates the two SQLite-backed Durable Object classes (`RaceRoom`, `CreateLimiter`). There is nothing else to set up: no KV, no secrets. Then set that address as the app's `raceRelayUrl` default.

To let a web page use the relay from a browser, add its origin to `ALLOWED_ORIGINS` in `wrangler.toml` and deploy again.

## Free plan and cost

SQLite-backed Durable Objects are on the Workers **Free** plan (only SQLite-backed ones are; that is why the migration uses `new_sqlite_classes`). Free daily limits (Cloudflare docs, Nov 2026): 100,000 requests, 13,000 GB-s duration, 5 million SQLite rows read, 100,000 rows written, 5 GB stored. Over a limit, further operations of that kind fail until 00:00 UTC.

What a race uses:

- **Requests:** each WebSocket connection is 1 request. Incoming messages count 20:1 (100 messages = 5 requests). Outgoing messages are free. Alarm runs count as requests (one per defend timeout or room closing, not one a second).
- **Rows written:** the room writes its snapshot only when it changed (1 row) and its alarm only when the time moved (1 row). A 4-player race of about 25 minutes writes very roughly 500 to 1,000 rows, so the free plan covers about 100 races a day. That is the limit to watch.
- **Duration:** hibernation means a room that waits costs (almost) nothing. The object only runs while it handles a message or an alarm.
- **Storage:** a few KB per open room, deleted when the room closes.

On the paid plan ($5/month base) the included amounts are far above that (50 million rows written a month, then $1 per million).

## Abuse notes

- Room codes are random (25^6, about 244 million), so rooms are hard to guess. Anyone who has a code can join until the race starts.
- One IP can make 10 rooms an hour. Sockets, message size and rate are capped per room and per connection.
- A socket that connects and never joins still holds one of the 8 slots until it closes or the room closes (at most 2 h).
