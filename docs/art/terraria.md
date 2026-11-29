# Terraria assets

These are made **after** choosing the companion ([companion.md](companion.md)). Always upload the chosen companion image first.

Terraria is **pixel art**. Its sprites are drawn small and shown at 2× (one art pixel = 2×2 screen pixels). The art uses:

- bright saturated colors;
- dark outlines that follow the color, not pure black;
- light from the top left.

**Style words to use:** "16-bit side-scrolling sandbox adventure pixel art, bright colors, colored dark outline, top-left light". **Never** use the game's name, its logo, or its real sprites.

The mod's folder is `integrations/terraria/GameLearning/` (branch `feature/terraria`, worktree `gl-terraria`).

---

## 1. Mod icons (needed now)

tModLoader looks for these files **next to `build.txt`**. Without them the mod shows a blank icon.

| File                | Final size | Where it shows                            |
| ------------------- | ---------- | ----------------------------------------- |
| `icon.png`          | **80×80**  | Mods list, Develop Mods                   |
| `icon_small.png`    | **30×30**  | the small mod icons on the main menu      |
| `icon_workshop.png` | 512×512    | the Steam Workshop page (when we publish) |

```
A pixel art game mod icon, 80 by 80 pixels look: this exact companion character's face, happy, in 16-bit side-scrolling sandbox adventure pixel art, bright colors, colored dark outline, top-left light, on a small dirt-and-grass block background with a tiny open book. Crisp pixels, no blur, no anti-aliasing.
```

For `icon_small`, simplify:

```
The same icon simplified to a 30 by 30 pixel look: only the character's face and eyes, 4-5 colors, crisp pixels, transparent background.
```

---

## 2. The pixel companion costume

The companion in Terraria's world: the same round body, big eyes and learning detail, in pixel art. A themed outfit is optional:

- a tiny mining helmet with a lamp (the lamp is its idea light);
- or a little leaf-and-acorn hat;
- or just the plain companion in pixels.

Today the Terraria mod shows questions on the app's overlay, so this sprite is for the **next step**: a pet that follows the player, like the game's own light pets.

**Explore:**

```
Turn this exact character into a 16-bit side-scrolling sandbox adventure pixel art pet sprite, about 20 by 20 art pixels (shown big), side view facing right, floating. Same round body, same big eyes, same colors, same [learning detail]. [Optional: wearing a tiny mining helmet whose lamp glows like an idea light.] Bright colors, colored dark outline, top-left light, crisp pixels, no anti-aliasing, transparent background.
```

**The sprite sheet** (frames stacked top to bottom, like Terraria's pets):

```
A vertical sprite sheet of this exact pixel pet, 8 frames stacked top to bottom, same size and position each, facing right: frames 1-4 floating idle (a gentle 1-pixel bob), frame 5 blink, frame 6 happy (eyes as arcs), frame 7 sad (droopy), frame 8 cheering (small sparkle pixels). Crisp pixels, transparent background, no gaps or labels.
```

| File (later)                  | Size                        | Notes                                                       |
| ----------------------------- | --------------------------- | ----------------------------------------------------------- |
| `Companion/CompanionPet.png`  | ~20×20 art px per frame, ×8 | Claude cleans the pixel grid and scales it to Terraria's 2× |
| `Companion/CompanionBuff.png` | 32×32                       | the buff icon that says the pet is out                      |
| `Companion/CompanionItem.png` | ~24×24                      | an item that summons the pet (e.g. "Study Lantern")         |

Buff and item icon prompts:

```
A 32 by 32 pixel art buff icon: this pixel companion's face inside a small square, bright colors, crisp pixels, transparent background.
```

```
A small pixel art item icon of a little lantern with a glowing open book inside, 16-bit sandbox adventure style, about 24 by 24 pixels, crisp pixels, transparent background.
```

---

## 3. A question panel inside Terraria (later)

The game's menus are **translucent blue panels** with a darker blue border and soft rounded corners, with white text that has a dark outline. A question card drawn in the game would match them.

```
A user interface mockup for a 16-bit sandbox adventure game: a translucent medium-blue rounded panel with a dark navy border in the center of the screen, a question at the top in white pixel font with dark outline, four answer buttons as smaller darker-blue rounded panels, a small pixel companion face at the top left corner of the panel. Game scene with grass, trees and a sunset blurred behind. 16:9.
```

Use this only as a **mockup** to agree on the layout. The panel itself would be drawn in code, with Terraria's own UI style, not pasted as an image.

---

## Pixel art tips

- AI pixel art is often "fake pixels": blurry edges, mixed pixel sizes. That is fine for exploring. For the final file, either:
  - ask for _"crisp pixels, no anti-aliasing, limited palette of 12 colors"_ and send it to Claude, who scales it down (nearest neighbour) to the real size and cleans the grid; or
  - redraw it over the AI image in **Aseprite**, **Piskel** (free, in the browser) or **LibreSprite** (free).
- Keep one palette for all frames, and write the colors down here once chosen:
  - Palette: _(to fill)_
- Check it in the game at 100% zoom, on both a dark cave and a bright sky.

## Checklist

- [ ] `icon.png` 80×80 and `icon_small.png` 30×30 sit next to `build.txt`, and the mod list shows them.
- [ ] The pixel companion is clearly the same character as in the app.
- [ ] Real pixels: one size, no blur, transparent background.
- [ ] Nothing copied from the game's sprites.
