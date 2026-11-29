# Our companion

The companion is a small friend who studies with you inside your games. It presents the questions, cheers, comforts, and later helps you in the game. It has **one identity** and **a costume for each game**. The full character brief is [../COMPANION.md](../COMPANION.md); this file contains the prompts.

**Never changes, in every design and every costume:**

- a small, round, floating body, with no legs;
- big eyes and a tiny mouth;
- one main color with a lighter belly;
- **one learning detail** on top, which stays in every costume.

It must read as a black silhouette at 48 px, and it must look good on dark game backgrounds.

**Personality:** curious, warm and a little silly; the player's study buddy, not a teacher. It is never disappointed. It gets excited by facts, and it is brave in a tiny way.

Current placeholder colors (drawn in code, `apps/desktop/src/renderer/src/Companion.tsx`): gold `#f4b942`, light belly `#fff4c2`, deep navy eyes `#1e2a4a`, blush `#f28c8c`. You can keep them or change them.

---

## Part 1: explore 4 directions

Run each prompt 2-3 times. Save the best of each in `art-source/01-explore/`.

### A. "Idea light": a golden ball with a glowing dot (closest to the placeholder)

```
A cute small round floating mascot character for a learning app for kids and gamers. Soft ball body, slightly wider at the bottom, warm gold color (#f4b942) with a lighter cream belly, very big deep-navy eyes with white highlights, tiny smile, small pink blush marks, two tiny stub arms. On top of its head floats a small glowing dot like an idea light. Flat 2D vector style, thick soft dark outline, one simple shadow tone, sticker look. Front view, centered, full body, transparent background, PNG.
```

### B. "Book bean": a bean with a book-shaped leaf

```
A cute bean-shaped floating study buddy mascot. Rounded bean body, amber orange with a pale peach belly, huge round eyes, tiny open smile, rosy cheeks, no legs, floats with a soft shadow under it. A tiny leaf on top of its head shaped like an open book with two pages. Clean flat vector, thick rounded outline, simple cel shading, friendly and curious. Front view, centered, full body, transparent background, PNG.
```

### C. "Lantern moth": a fluffy round moth with glowing wing-tips

```
A tiny round fluffy moth-like companion creature, almost a ball, with two small soft wings and two short feathery antennae. Its belly glows softly like a lantern (warm yellow light). Big dark eyes with sparkles, small happy mouth. Colors: deep teal body, glowing gold belly and wing tips. Flat 2D game art, thick soft outline, minimal shading, readable at small size. Front view, centered, full body, transparent background, PNG.
```

### D. "Star spark": a soft star with a scarf

```
A cute soft five-point star character with very rounded points, puffy like a pillow, floating. Pale sky-blue with a white belly area, big navy eyes, tiny smile, blush marks. It wears a small red scarf whose ends flutter behind it. A tiny glowing pencil-tip spark on its top point. Flat vector mascot, thick soft outline, one shadow tone. Front view, centered, full body, transparent background, PNG.
```

### Your own direction

Use this template and change only the parts in [brackets]:

```
A cute small floating companion mascot: [shape], [main color] with a lighter belly, very big [eye color] eyes, tiny mouth, [learning detail on top]. No legs, it floats. Flat 2D vector, thick soft outline, one shadow tone. Front view, centered, full body, transparent background, PNG.
```

### Compare them

Put the favourites side by side in one chat and ask:

```
Here are 4 mascot designs. For each, show it at the same size as a solid black silhouette, and once very small (48 pixels) on a dark cave background. Put them in one image in a row.
```

Then choose. Write the choice in [README.md](README.md#choices-and-status).

---

## Part 2: the moods sheet

Upload the chosen image. Start every message in this chat with:

> Use this exact character: same body shape, same eyes, same colors, same outline thickness. Only the face and pose change.

**One sheet first** (to check the character stays the same):

```
A character sheet of this exact character in 6 moods, in a 3x2 grid, same size each, labelled: Idle (calm, eyes open), Happy (eyes closed as happy arcs, big smile, small hop), Sad (droopy eyes, small frown, sinking a little), Talking (mouth open mid-word), Thinking (eyes looking up, a small question mark), Cheering (spinning, sparkles around it). Transparent background, PNG.
```

**Then one image per mood** (cleaner to cut). Repeat with each line:

```
This exact character, [MOOD], centered, full body, transparent background, PNG.
```

| File name                      | [MOOD] text                                      | Used when                       |
| ------------------------------ | ------------------------------------------------ | ------------------------------- |
| `companion-idle.png`           | calm, eyes open, gentle smile                    | waiting                         |
| `companion-blink.png`          | same as idle but eyes closed (thin lines)        | blinking (pairs with idle)      |
| `companion-happy.png`          | eyes closed as happy arcs, big smile, small hop  | right answer, greeting          |
| `companion-sad.png`            | droopy eyes, small frown, sinking slightly       | wrong answer, the player died   |
| `companion-talking.png`        | mouth open mid-word                              | speech bubble                   |
| `companion-talking-closed.png` | same as talking but mouth closed                 | talking animation (other frame) |
| `companion-thinking.png`       | eyes looking up, a small question mark beside it | a question is on screen         |
| `companion-cheering.png`       | tilted mid-spin, sparkles around it              | streak, reward                  |

**For animation (optional, ask once the moods look right):**

```
The same character split into separate parts on one transparent sheet, not overlapping: the body without a face, the eyes (open), the eyes (closed), the mouth (smile), the mouth (open), the mouth (frown), the learning detail on top, the blush marks. Same scale as the full character. Transparent background, PNG.
```

---

## Part 3: app pieces

| Asset          | Final size             | Goes to                                          | Prompt                                                                                                                                                                |
| -------------- | ---------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App icon       | 256×256 (made at 1024) | `apps/desktop/build/icon.png`                    | `An app icon: this exact character's happy face filling a rounded square, dark navy background with a soft gold glow behind it. Simple, bold, readable at 32 pixels.` |
| Tray icon      | 32×32 and 64×64        | `apps/desktop/resources/tray.png`, `tray@2x.png` | `This character as a tiny flat icon: only its silhouette shape and eyes, two colors, no outline details, transparent background. Must read at 16 pixels.`             |
| Website mascot | SVG or 1024 PNG        | `apps/site/src/assets/companion.svg`             | `This exact character waving hello, slightly turned, cheerful, transparent background, PNG.`                                                                          |
| Speech bubble  | 9-slice, 256×128       | later                                            | `A soft rounded speech bubble with a small tail at the bottom left, cream fill, thick dark outline matching this character, empty inside, transparent background.`    |

---

## Checklist before saying "done"

- [ ] The silhouette reads at 48 px.
- [ ] All moods have the same body size and position (eyes in the same place).
- [ ] The backgrounds are really transparent (check on a dark background).
- [ ] The learning detail is visible in every mood.
- [ ] A prompt `.txt` is next to every chosen image.
