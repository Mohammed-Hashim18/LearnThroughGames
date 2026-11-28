# Study race (multiplayer, first version)

Two to four friends each play their own game on their own PC. Right answers give **power cards**. A card either helps you (a **boost**) or annoys a rival for a few seconds (a **sabotage**). When a sabotage comes at you, you get a quick question: answer it right and the sabotage is cancelled. The first to reach the goal wins, and everyone sees what they learned.

This is the "Study race" idea from [IDEAS.md](IDEAS.md) (V3, #38), built small: LAN and online, Hollow Knight + the simulator, 4 boosts, 3 sabotages, answer to defend.

## Rules (every number is a room setting)

- **Goal:** first to `goal` right answers (default 20) wins. If `timeLimitMinutes` (default 25) runs out first, the most right answers wins (tie: fewer questions asked wins, then a draw).
- **Cards:** each right answer gives 1 card, picked at random from the enabled cards. A hand holds at most `handSize` (default 3); a new card when the hand is full is lost. Wrong answers never hurt.
- **Boosts** (on yourself):
  - `geo`: `currency.grant` amount 30
  - `mask`: `health.restore` amount 1
  - `soul`: `hollow-knight:soul.grant` amount 33
  - `ward`: blocks the next sabotage aimed at you (room-level, no game effect). Lasts until used.
- **Sabotages** (on one rival):
  - `darkness`: `hollow-knight:darkness` params `{ seconds: 10 }`. The screen goes dark around the Knight (a vignette, never fully black).
  - `soul-drain`: `hollow-knight:soul.drain` params `{ amount: 33 }`
  - `heavy-feet`: `hollow-knight:slow` params `{ seconds: 8, factor: 0.7 }` (run speed only)
- **Fair play:**
  - A sabotage never kills, never touches saves, lasts at most 15 s, and is shown clearly ("Sara sent Darkness!").
  - `sabotageCooldownSeconds` (default 20) per sender. A player can be hit at most once per `targetCooldownSeconds` (default 30) by anyone.
  - **Answer to defend:** the target gets a quick multiple-choice question from their own pack, `defendSeconds` (default 10). Right: cancelled ("Defended!"). Wrong or time-out: it applies. `defendEnabled` (default on).
  - **Catch-up** (`catchUp`, default on): the player in last place gets 2 cards per right answer when they are 5 or more answers behind.
  - If the target's game cannot apply an effect (it is not in its `hello` capabilities), the sabotage turns into a companion message only and the sender is told "Sara's game can't do Darkness, sent a cheer instead". Boosts likewise fall back to XP. The UI never claims an effect that did not happen.
- **Each player has their own pack and their own FSRS progress.** Race answers count as normal reviews.
- The room's rules win over each player's own settings (ADR 0008 layer 6). The host picks them when creating the room. A parent PIN can lock "join races" off.

## How it is built

```
 Player A PC                                   Player B PC
 game ─ hub ── race client ─┐           ┌─ race client ── hub ─ game
                            │ room link │
                            └── Room ───┘
          Room = LAN host (inside one player's hub)  OR  online relay (Cloudflare Durable Object)
```

- **Room logic is one pure module**: `packages/core/src/race/room.ts` (no IO). It holds players, hands, cooldowns, wards, attacks, scores, the clock (time passed in) and the end. Input: room messages + `now`. Output: messages to send to whom. The LAN host and the online relay both run this same module, so rules are identical.
- **Each hub stays the judge of its own player's answers** (friends' trust model, as in IDEAS.md). The hub tells the room "right answer"; the room hands out cards. The room never sees questions or answers, only counts.
- **The hub's race client** (`packages/hub/src/race/`) connects to a room URL over WebSocket, forwards right answers, plays cards, turns incoming attacks into a defend question, and turns applied boosts/sabotages into normal `effect` messages for the local game (with `effect.result` reported back to the room).
- **LAN host:** "Host a race" starts a room server inside the host's hub on `0.0.0.0:47476` (setting `raceLanPort`). Accepts private addresses (10/8, 172.16/12, 192.168/16, 169.254/16) and the VPN range 100.64/10 (Tailscale, ZeroTier-style), plus `raceLanAllowAny` (off) for other VPNs. Joining: room code (6 letters, no look-alikes like O/0, I/1) + the host's address, or a QR code / join link `glrace://<host>:<port>/<code>`. Each player gets their own token on join (like the phone gateway).
- **Online relay:** `apps/race-relay`, a Cloudflare Worker with one Durable Object per room (WebSocket hibernation API). `POST /rooms` → `{ code }`; `GET /rooms/<code>` upgrades to a WebSocket. No accounts, no storage after the room ends, names only, rate limits per IP, max 4 players, rooms close after 2 h. Default address is a setting (`raceRelayUrl`); not deployed until the maintainer approves.
- **If the online relay is down**, the app says so and offers "Host on this network instead".

## Online relay

Built as described above, in [`apps/race-relay`](../apps/race-relay/README.md). Where it adds to or differs from the plan:

- `POST /rooms` takes an optional `{ rules }` (a rules patch: the room's defaults; the host can still override them in `race.start`).
- A room closes 2 h after it was made, **or** 10 minutes after the last player left (or if nobody joins), **or** 10 minutes after the race ended (time to read the standings or start again). Its storage is deleted when it closes, not at the moment of `race.ended`. Everyone gets `race.error` `room-closed` first.
- Limits: 4 players (room module), 8 open sockets per room, 4 KB per message (`too-big`), 20-message bursts then 5 a second per connection (`rate-limited`, a flood is closed), 10 rooms per IP an hour (`429`).
- Browsers must come from a page in `ALLOWED_ORIGINS` (empty by default); the app's Node `ws` sends no Origin.
- The text `ping` gets `pong` without waking the room (keep-alive).

## Room messages (`race/1`, JSON over WebSocket)

Every message has `type`. Zod schemas live in `packages/protocol/src/race.ts` (exported, JSON Schema generated like the rest).

Player → room:

| type          | fields                                                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `race.join`   | `protocol: "race/1"`, `code`, `name` (1–20 chars), `game` (integration id or `"none"`), `capabilities: string[]` (effects the player's game can apply), `token?` (to rejoin) |
| `race.ready`  | `ready: boolean`                                                                                                                                                             |
| `race.start`  | host only; `rules?` (override defaults)                                                                                                                                      |
| `race.answer` | `correct: boolean` (the hub's verdict for a normal question)                                                                                                                 |
| `race.play`   | `card` (card id from hand), `target?` (player id, sabotages only)                                                                                                            |
| `race.defend` | `attackId`, `correct: boolean`                                                                                                                                               |
| `race.effect` | `attackId` or `boostId`, `status: "applied" \| "rejected" \| "failed"` (from the game's `effect.result`)                                                                     |
| `race.leave`  | —                                                                                                                                                                            |

Room → player:

| type           | fields                                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `race.welcome` | `playerId`, `token`, `host: boolean`                                                                                                                                         |
| `race.state`   | `phase: "lobby" \| "racing" \| "ended"`, `rules`, `players: [{ id, name, game, ready, right, answered, hand: number, ward, connected }]`, `endsAt?`, `you: { hand: Card[] }` |
| `race.card`    | `card` (new card in your hand), `reason: "answer" \| "catch-up"`                                                                                                             |
| `race.attack`  | `attackId`, `from`, `card`, `defendSeconds` (to the target: ask a defend question now)                                                                                       |
| `race.apply`   | `attackId` or `boostId`, `effect: { name, params }` (to the player whose game should apply it)                                                                               |
| `race.event`   | feed line for everyone: `{ kind: "played" \| "defended" \| "blocked" \| "applied" \| "fallback" \| "joined" \| "left", from?, to?, card? }`                                  |
| `race.ended`   | `winner?`, `standings: [{ id, name, right, answered, cardsPlayed, defended }]`                                                                                               |
| `race.error`   | `code`, `message`                                                                                                                                                            |

Card: `{ id, kind: "geo" | "mask" | "soul" | "ward" | "darkness" | "soul-drain" | "heavy-feet" }`.

## Screens

- **Main window:** "Race with friends": Host on this network / Host online / Join (code + address or link). Lobby: players, ready ticks, the host's rules, Start.
- **Overlay:** hand of up to 3 cards (keys `Ctrl+Alt+1..3` to play; sabotage asks for a target if there are 2+ rivals, else goes to the only rival), a small race bar (everyone's right answers vs the goal), a feed of events, the defend question card with a 10 s timer.
- **Hollow Knight:** the sabotage effects, plus the race bar and incoming-attack banner drawn by the mod (as `message.show` until the mod has its own race UI).
- **End:** standings and, per player, the facts they learned or missed in this race.

## Out of scope for this version

Teams, buzzer rounds, ghost races, cross-game percentage goals, Question Link (Death Link), streamer view of the race, leaderboards. See IDEAS.md.
