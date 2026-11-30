# Art with GPT: how we make our assets

This folder contains briefs and ready-to-paste prompts for making Game Learning's art with ChatGPT's image generation. The goal is to **try several designs**, pick the best, and then make every asset in that one style.

| File                                 | What                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| [companion.md](companion.md)         | Our own companion: 4 design directions to try, then the moods sheet and the app pieces |
| [hollow-knight.md](hollow-knight.md) | The companion's Hollow Knight costume, the question card ornaments, the mod's icon     |
| [terraria.md](terraria.md)           | The Terraria pixel costume, the tModLoader mod icons, a future in-game question card   |

Start with **companion.md**. The other two costumes must reuse the companion you choose.

## Rules (read once)

1. **Our own art, inspired, never copied.** Do not ask for "the Knight", "Grimmchild" or any real game sprite. Do not write the game's name in prompts either: describe the style instead (the prompts here already do). Do not upload screenshots of the games as references. This keeps the art ours, so it can ship in the open-source app.
2. **Licence.** Images you make with ChatGPT are yours to use. We ship them under **CC BY 4.0** like the rest of the art. Keep the prompt you used next to each file (see "Where files go").
3. **One character, many images.** Image models drift. Once you like a design:
   - Upload that image back in every new chat and start with: _"Use this exact character: same body shape, same eyes, same colors, same outline thickness."_
   - Change **one thing per prompt** (one mood, one costume).
4. **Transparent background.** Add "transparent background, PNG" to every asset prompt. If it comes back with a background, reply: _"Same image, transparent background."_
5. **Size.** ChatGPT makes square images (1024×1024) or wide/tall ones (1536×1024, 1024×1536). Make everything big; we shrink it to the exact size later (the tables list the final sizes). For pixel art, see [terraria.md](terraria.md#pixel-art-tips).
6. **Silhouette test.** Shrink the companion to 48×48 and fill it black. If you can still tell what it is, the design works.

## How a session goes

1. **Explore** (companion.md, part 1): run the 4 direction prompts, 2-3 times each. Save the best 1-2 of each.
2. **Choose:** put the favourites side by side, test them at 48 px, and choose one. Write the choice in the table below.
3. **Moods sheet** (companion.md, part 2): the same character in 6 moods.
4. **Costumes:** Hollow Knight, then Terraria, each from the chosen character.
5. **Small pieces:** card ornaments, icons.
6. Send the files to Claude: it cuts, resizes and names them, and wires them into the app, the HK mod and the Terraria mod (then reruns the tests and screenshots).

## Where files go

Put the images you like (big, untouched) in `art-source/` at the repo root. Use one folder per round, with the prompt in a `.txt` next to each image:

```
art-source/
  01-explore/  A-idea-light-1.png  A-idea-light-1.txt  B-book-bean-1.png …
  02-moods/    happy.png  sad.png …
  03-hollow-knight/ …
  04-terraria/ …
```

Final, resized files go where each brief says (for example `integrations/hollow-knight/art/`).

## Choices and status

| Asset                         | Brief                                                               | Status    | Choice / notes |
| ----------------------------- | ------------------------------------------------------------------- | --------- | -------------- |
| Companion design direction    | [companion.md](companion.md#part-1-explore-4-directions)            | not begun |                |
| Companion moods (6)           | [companion.md](companion.md#part-2-the-moods-sheet)                 | not begun |                |
| App icon + tray icon          | [companion.md](companion.md#part-3-app-pieces)                      | not begun |                |
| Hollow Knight costume + moods | [hollow-knight.md](hollow-knight.md#1-the-costume)                  | not begun |                |
| HK question card ornaments    | [hollow-knight.md](hollow-knight.md#2-the-question-card)            | not begun |                |
| Terraria mod icons            | [terraria.md](terraria.md#1-mod-icons-needed-now)                   | not begun |                |
| Terraria pixel companion      | [terraria.md](terraria.md#2-the-pixel-companion-costume)            | not begun |                |
| Terraria question panel       | [terraria.md](terraria.md#3-a-question-panel-inside-terraria-later) | later     |                |
