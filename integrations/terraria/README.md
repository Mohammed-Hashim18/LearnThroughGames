# Game Learning for Terraria (tModLoader)

Study inside Terraria. The mod tells the Game Learning app about natural moments, and the app asks a question from your own notes. Right answers give coins, life and buffs.

> **Status:** first version. It **compiles against tModLoader 2026.09** with no warnings, but has **not been played in the real game yet**. The game-independent parts are tested (`dotnet test integrations/terraria/tests`), and the hub side is tested with a fake Terraria (`packages/hub/src/terraria.test.ts`).

## What it does

| In Terraria                     | Moment sent                     | Notes                                                                                             |
| ------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------- |
| You die                         | `player.died`                   | The respawn timer is a natural pause; `data.boss` says if a boss was alive                        |
| A boss appears / leaves or dies | `boss.started` / `boss.ended`   | Checked twice a second, so it works on a multiplayer client too; a boss in many parts counts once |
| You sleep in a bed for 2 s      | `player.rested`                 | Terraria's bench                                                                                  |
| You stay in a new biome for 3 s | `area.entered`                  | `data.area` (forest, desert, jungle, dungeon…), `data.first`; not the spawn biome                 |
| You talk to a town NPC          | `npc.talked`                    | The app may answer with a fact (printed in the chat when the font can draw it)                    |
| You enter / leave a world       | `play.started` / `play.stopped` |                                                                                                   |

| Reward (effect)         | params            | In the game                              | Default per right answer                       |
| ----------------------- | ----------------- | ---------------------------------------- | ---------------------------------------------- |
| `terraria:coins`        | `amount` (silver) | Coins at your feet (100 silver = 1 gold) | 50 silver (the "Geo per right answer" setting) |
| `terraria:heal`         | `amount` (life)   | Heals you                                | 40 (a companion power)                         |
| `terraria:ironskin`     | `amount` (s)      | Ironskin buff (+8 defense)               | 20 s (a companion power)                       |
| `terraria:regeneration` | `amount` (s)      | Regeneration buff                        | not offered by default                         |
| `message.show`          | `text`            | A line in the chat                       |                                                |

**The companion** floats behind and above your character, looking the way you look, and follows like a pet (it trails a little and reappears beside you after a teleport or respawn). It reacts as you play:

- it **thinks** while a question is open;
- it is **happy** or **sad** after the answer, and **cheers** when a reward arrives;
- it **blinks** now and then;
- when you die, it stays at that spot while you answer the respawn question.

It shows only while the app is running and the questions come to the game; otherwise (questions set to the app window, or an Arabic pack) the overlay shows its own companion instead, never both. It follows the app's companion settings (**Companion**, **Companion in the game**, **Where the companion is: Hidden**, and **Less motion** for no hover). For now its pictures are rendered from the app's drawing (`Companion/*.png`, 40×40, `render:terraria-icons`); the final pixel art is planned in `docs/art/terraria.md`.

**The Nurse:** a right answer to a question after a death makes your next visit to the Nurse free. Up to 3 visits are saved with your character. This follows the app's "Companion's powers" setting and works when questions are on the card in the game; a chat line tells you when you earn one and when you use one.

Rewards that arrive while you are dead (death questions are answered during the respawn timer) wait for the respawn and are applied then; after 60 s they are reported as failed, never lost silently. The chat gets a short line when a question is waiting, after the answer and when a reward arrives.

**Questions appear on a card drawn inside Terraria**, in the game's own blue panels, so they work in full screen too:

- Answer with the mouse, **1-4**, or **T / F** for true / false. The number keys don't switch your hotbar while the card is open.
- **Later** puts the question away.
- The card shows the time left, then the answer with the right option in green and the explanation, for "Time to read the answer".
- Short lessons (the bed moment, in templates that teach first) appear on the card with **Continue** (or Enter).
- Study breaks get a chat line.

The card shows multiple-choice and true/false questions. While Terraria is connected, the app asks only those (the other types need the overlay's keyboard or drag-and-drop). With **Show questions: On the app window** in the settings, questions go to the overlay or your phone instead (play in windowed or borderless mode).

**Settings inside Terraria:** Settings → Mod Configuration → Game Learning shows the app's main settings:

- the template;
- when questions come (death, bed, new biome, boss, every N minutes, the wait between death questions, warm-up);
- hints, time to answer, the daily goal and NPC facts;
- rewards (silver coins per right answer, the companion's powers, the knowledge bonus);
- the companion (on, next to you or hidden, less motion);
- answer sounds and high contrast.

The page fills itself from the app, and a saved change goes to the app, which applies it a moment later (to Terraria's own settings when the app has them). If a parent PIN locks the settings, or the app is not running, nothing changes and a chat line says why. The full list of settings stays in the app.

**Arabic:** Terraria's font has no Arabic letters (they would show as boxes). With an Arabic pack the mod tells the app it cannot draw Arabic (`surface.languages`), so questions stay on the overlay or the phone, where Arabic works, and Arabic text is never printed in the chat.

## Install (players)

1. Install and run the Game Learning app ([Try it](../../README.md#try-it)).
2. Install **tModLoader** from Steam (free; you need to own Terraria) and start it once.
3. For now the mod is built from source (below). Later: Steam Workshop.

## Build (developers)

1. Start tModLoader once, until the main menu. It creates `Documents\My Games\Terraria\tModLoader\ModSources` (also when Documents is in OneDrive) and downloads its own .NET runtime.
2. `pnpm terraria:link` links `integrations/terraria/GameLearning` into ModSources (a junction, no admin rights).
3. In tModLoader: **Workshop → Develop Mods → Game Learning → Build + Reload**. Without opening the game: `"<tModLoader folder>\dotnet\dotnet.exe" tModLoader.dll -server -build "<ModSources>\GameLearning"` (run in the tModLoader folder) writes `Mods\GameLearning.tmod` and enables it. (That build prints "Image loading failed" for `icon_small.png`: without a screen it cannot convert the picture, so it packs the PNG as it is. Build + Reload in the game converts it.)
4. Start the Game Learning app, enter a world, die: a question appears on the overlay.

Tests of the parts that need no game: `dotnet test integrations/terraria/tests`.

## Layout

| Path                                      | What                                                                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GameLearning/Core/`                      | No Terraria code: hub connection, moments (biomes, bosses, sleep), rewards, chat lines, rewards held while dead. Tested.                                                                   |
| `GameLearning/*.cs`                       | The thin tModLoader layer: `HubSystem` (connection, rewards, boss check), `LearnerPlayer` (death, biome, bed), `NpcWatch` (town NPC talk)                                                  |
| `GameLearning/icon.png`, `icon_small.png` | Mod icons (80×80 mods list, 30×30 main menu). For now rendered from the companion drawing: `pnpm --filter @game-learning/desktop render:terraria-icons`; final art: `docs/art/terraria.md` |
| `GameLearning/build.txt`                  | Mod name, version, `side = Client` (each player's own app; works in multiplayer as a client)                                                                                               |
| `tests/`                                  | xUnit tests of `Core/`                                                                                                                                                                     |

## Next

- Build and play-test in the real game (first time: check the API names compile against the installed tModLoader).
- The card with a controller; ordering and matching questions on the card.
- Boss summons ask first (Hardcore).
