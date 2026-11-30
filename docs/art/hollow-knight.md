# Hollow Knight assets

These are made **after** choosing the companion ([companion.md](companion.md)). Always upload the chosen companion image first.

**Style words to use** (instead of the game's name):

- dark hand-inked fairy-tale bug kingdom;
- thin pale ink lines on deep black;
- muted blue-grey;
- soft white "soul" glow;
- gothic, quiet, melancholic but cute.

**Never** ask for the Knight, the game's characters, its logo or its sprites. The art must be ours.

Where the mod uses the files: `integrations/hollow-knight/art/`. Today these are placeholders, rendered from code: `pnpm --filter @game-learning/desktop render:companion` makes the companion ones, and `node scripts/hk-card-art.mjs` makes the card ones. A new picture must keep **the same file name and size**; Claude can then swap it in and rebuild the mod.

---

## 1. The costume

The same body and the same big eyes, so it is clearly our companion, dressed for that world:

- **A white bug mask** over the face, with **two small horns**. The big eyes stay, as hollow black shapes in the mask.
- **An ink-black body**, with a slightly ragged cloak edge at the bottom.
- **The learning detail stays.** For example, the glowing idea dot becomes a pale soul light.

**Explore** (2-3 tries, upload the chosen companion first):

```
Use this exact character (same body shape and size). Dress it as a creature from a dark hand-inked fairy-tale bug kingdom: a smooth white mask over its face with two small curved horns on top, its big eyes now hollow black shapes in the mask, an ink-black body with a slightly ragged cloak edge at the bottom. Its [learning detail] becomes a pale glowing soul light. Thin pale ink outline, muted blue-grey highlights, soft white glow. Cute, not scary. Front view, centered, full body, transparent background, PNG.
```

Variations to try:

- _"…the mask is rounder and covers the whole top half, horns very short."_
- _"…a small cloak with a pointed hood, mask peeking out."_
- _"…three-quarter view, facing right"_ (the mod mirrors it to face left).

**Moods** (the mod uses these names; final size **192×192**, three-quarter view facing right, heavier and slightly wobbly ink outline):

```
This exact masked character, three-quarter view facing right, [MOOD], heavy slightly wobbly hand-inked outline, transparent background, PNG.
```

| File                           | [MOOD]                                                          |
| ------------------------------ | --------------------------------------------------------------- |
| `companion-idle.png`           | calm, floating                                                  |
| `companion-blink.png`          | calm, eye holes closed to thin curved lines                     |
| `companion-happy.png`          | eye holes as happy arcs, small hop                              |
| `companion-sad.png`            | eye holes drooping, sinking slightly                            |
| `companion-talking.png`        | a small mouth slit open under the mask                          |
| `companion-talking-closed.png` | same, mouth closed                                              |
| `companion-thinking.png`       | looking up, a small pale question mark                          |
| `companion-cheering.png`       | mid-spin, pale soul sparkles around it                          |
| `companion-general.png`        | **the normal companion** (no costume), same view, for the intro |
| `companion-reveal.png`         | half-transformed: dark ink splashing off it, mask appearing     |

**The transformation at save load** (optional; an animation strip):

```
A horizontal strip of 4 frames of this character transforming: 1) normal colors, falling, 2) fading to a black silhouette, 3) black ink splashing outward, 4) coming back in the white bug mask and black cloak. Same size each frame, transparent background, PNG.
```

---

## 2. The question card

The card that appears in the middle of the screen when the Knight dies. Ornaments are **thin pale lines** (`#eef0f4`) with a soft white glow on transparent, like the game's own menus, but our own drawing.

| File                    | Final size | What                                           |
| ----------------------- | ---------- | ---------------------------------------------- |
| `card-fleur-top.png`    | 800×160    | ornament above the question                    |
| `card-fleur-bottom.png` | 800×112    | smaller ornament under the answers             |
| `card-divider.png`      | 800×32     | thin line between the question and the answers |
| `card-frame.png`        | 320×320    | corner frame (9-slice: corners stay sharp)     |
| `card-glow.png`         | 256×64     | glow behind the chosen answer                  |
| `card-pointer.png`      | 96×48      | small pointer next to the chosen answer        |

Make them wide (1536×1024) and crop:

```
A symmetrical ornamental header flourish for a fantasy game menu: thin pale silver-white ink lines, elegant curls and a small pointed fleur in the center, spreading left and right, very thin lines with a soft white glow, on a transparent background. Gothic bug-kingdom fairy-tale style, minimal, lots of empty space. Wide format, PNG.
```

```
A thin horizontal divider line for a dark fantasy game menu: a single pale silver-white line that fades at both ends, a tiny diamond in the middle, soft white glow, transparent background, wide format, PNG.
```

```
A small pale silver-white menu pointer for a dark fantasy game: a curled ornamental arrow pointing right, thin ink lines with a soft glow, transparent background, PNG.
```

```
A square ornamental frame for a dark fantasy game dialog: thin pale silver-white lines, decorated corners with small curls, plain straight edges between the corners, transparent inside and outside, PNG.
```

---

## 3. Extra pieces (later)

| What                       | Prompt idea                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Mod icon (Lumafly listing) | `A square icon: this masked character's face, white mask on deep black, soft soul glow, bold and simple, PNG.`    |
| "Listening…" sign          | `A tiny pale ink ear-shaped glyph with three sound arcs, soft glow, transparent background.`                      |
| Reward toast icons         | `A small pale ink icon of [a shell coin / a soul orb / a shield], thin lines, soft glow, transparent background.` |
| Loading-screen fact frame  | `A long thin ornamental frame for one line of text, pale ink curls at both ends, transparent, wide format.`       |

## Checklist

- [ ] The masked companion is still clearly _our_ companion next to the normal one.
- [ ] Nothing copies a real character, logo or sprite.
- [ ] Sizes and file names match the tables.
- [ ] It looks right on a black background at 100% size.
