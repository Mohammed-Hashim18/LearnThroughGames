# Luanti integration (free game)

A mod for [Luanti](https://www.luanti.org/) (formerly Minetest), the free and open-source voxel game. Anyone can try Game Learning with it, without buying a game.

**Status: 🧪 built and tested automatically, not yet tried in the real game.** See [TESTING-STATUS.md](../../docs/TESTING-STATUS.md).

What it does:

- sends `play.started` when you join or respawn, `play.stopped` when the last player leaves, `player.died` when you die, `player.rested` when you lie down in a bed (games with Minetest Game's `beds` mod), and `area.entered` when you walk (or teleport) into another 256×256 region;
- **draws the questions in the game** with formspecs (Luanti's dialog windows): multiple choice, true/false, typed answers, ordering and matching (one dropdown per place), plus short lessons and the answer's explanation;
- rewards: `currency.grant` gives food (bread or an apple, whichever the game has; 2 items for the app's default reward), `health.restore` heals (amount in hearts), `message.show` writes in the chat. Facts ("Did you know?") and study breaks show in the chat.

Luanti cannot pause (it may be multiplayer), so a question is just a window you answer or close. **Later** (or Esc) skips it. When you die, the question waits until you press Respawn.

## Install (players)

1. Get **Luanti** from [luanti.org](https://www.luanti.org/downloads/) and install **Minetest Game** (Luanti's main menu → Content → Browse online content → Minetest Game). Other games work too; beds and food depend on the game.
2. Copy the folder `mods/game_learning` from this repository into Luanti's `mods` folder:
   - Windows (portable zip): `<Luanti folder>\mods\game_learning`
   - Linux: `~/.minetest/mods/game_learning` (or `~/.luanti/mods/` in new versions)
   - macOS: `~/Library/Application Support/minetest/mods/game_learning`
3. **Allow the mod to talk to the app on your computer.** Luanti blocks HTTP for mods unless you list them: main menu → Settings → All settings → search **HTTP mods** → enter `game_learning`. Or add this line to `minetest.conf`:

   ```
   secure.http_mods = game_learning
   ```

   This is Luanti's own opt-in. The mod only talks to `127.0.0.1` (this computer).
4. Select your world → **Select Mods** → turn on `game_learning` → Save.
5. Start the **Game Learning app**. In its main window, open **Connect another game (Luanti)**: it shows a line like `/gl_connect 47474 3f9c…`. Press **Copy**.
6. Play the world, open the chat (**T**), paste the line and press Enter. You see "Connected to the Game Learning app."
7. Die (or sleep in a bed at night). A question appears.

The port and token stay the same when the app restarts, so step 6 is needed only once per world. To set them for **every** world instead, put them in Settings → All settings → Mods → game_learning (`game_learning.port`, `game_learning.token`).

**Commands:** `/gl_connect <port> <token>` (needs the `server` privilege, which you have in single player), `/gl_status`.

**Settings** (Settings → All settings → Mods → game_learning): the reward item, how much reward makes one item, the most items per answer, the region size for new areas (0 = off), how often the mod asks the app for news.

**Something wrong?** `/gl_status` says whether the world is connected. Luanti's log is `debug.txt` in its folder (lines with `[game_learning]`). The app's log: tray icon → Open log.

### Arabic

Luanti's fonts do not join Arabic letters or lay them out right to left, so Arabic questions in the game's window will look broken. For an Arabic pack, set **Where questions appear** to the app's window (`"questionScreen": "overlay"` in Settings). The app's window then draws the question over Luanti (use windowed or borderless mode), and the mod still sends deaths and gives rewards.

## How it connects

Luanti mods cannot open WebSockets, only plain HTTP requests (`core.request_http_api()`). So the mod uses the hub's **HTTP bridge** ([PROTOCOL.md](../../docs/PROTOCOL.md#7-http-bridge-for-games-without-websockets)): it says hello once, then asks `GET /game/poll` about every second. A world that stops asking for 10 seconds counts as disconnected. If the app restarts, the mod says hello again by itself.

## Files

| File                                  | What it does                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| `mods/game_learning/init.lua`         | Game glue: events, formspecs, rewards, chat commands                                  |
| `mods/game_learning/hub.lua`          | HTTP client for the bridge: hello, poll, send; never crashes the game on errors       |
| `mods/game_learning/logic.lua`        | Pure logic (no game API): formspec text, reading answers, reward sizes, `/gl_connect` |
| `mods/game_learning/settingtypes.txt` | The mod's settings in Luanti's settings menu                                          |
| `test/logic-port.ts`                  | A line-by-line TypeScript copy of `logic.lua`                                         |
| `test/logic.test.ts`                  | Tests of that copy (answers checked against the protocol schemas) and the Lua files   |

**Tests without the game.** The repository has no Lua interpreter, so `logic.lua` has a TypeScript twin that is unit-tested (`pnpm --filter @game-learning/luanti test`). The tests also check that both files have the same functions and question kinds, that every Lua block is closed, and that the routes and headers match the hub. The full bridge flow (hello → death → question → answer → feedback → reward → effect result) is tested in `packages/hub/src/http-bridge.test.ts` with a fake Luanti-like HTTP client. **Change `logic.lua` and `test/logic-port.ts` together.**
