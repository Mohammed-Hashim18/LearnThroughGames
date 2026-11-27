/**
 * Renders the companion (the overlay's own drawing, Companion.tsx) into small transparent PNGs
 * for the Hollow Knight mod, which draws it inside the game (issue #93). The mod embeds them
 * (integrations/hollow-knight/art). Run again after changing the drawing:
 *
 *   pnpm --filter @game-learning/desktop render:companion
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Companion,
  type Costume,
  type Entrance,
  type Mood,
} from '../src/renderer/src/Companion.tsx';

/** Pixels per side of each PNG. The mod scales it to about 120 px at 1080p. */
const SIZE = 192;
const out = resolve(import.meta.dirname, '../../../integrations/hollow-knight/art');

interface Frame {
  file: string;
  mood: Mood;
  costume?: Costume;
  entrance?: Entrance;
  /** Extra CSS for an animation frame (a blink, the mouth half closed). */
  css?: string;
}

const FRAMES: Frame[] = [
  { file: 'idle', mood: 'idle' },
  {
    file: 'blink',
    mood: 'idle',
    css: '.companion-eyes{transform-box:fill-box;transform-origin:center;transform:scaleY(0.12)}',
  },
  { file: 'happy', mood: 'happy' },
  { file: 'sad', mood: 'sad' },
  { file: 'thinking', mood: 'thinking' },
  { file: 'talking', mood: 'talking' },
  {
    file: 'talking-closed',
    mood: 'talking',
    css: '.companion-talk{transform-box:fill-box;transform-origin:center;transform:scaleY(0.35)}',
  },
  { file: 'cheering', mood: 'cheering' },
  { file: 'reveal', mood: 'idle', entrance: 'reveal' },
  // The general look, for the entrance: it drops in golden, then changes into the costume.
  { file: 'general', mood: 'happy', costume: 'general' },
];

/**
 * The static look of companion.css (the glow of the light); the mod animates the rest.
 * Mod-only touches (the overlay's drawing stays as it is), to sit in Hollow Knight's world:
 * - it looks to the right (the mask, horns and face turn a little, a three-quarter view), so
 *   the mod can mirror it to look the way the Knight looks;
 * - a heavier ink outline, slightly wobbly like a hand-inked line (an SVG turbulence filter).
 */
const BASE_CSS = `
  html, body { margin: 0; background: transparent; }
  svg { display: block; }
  .companion-shadow { display: none; }
  /* Thicker ink strokes on the body, the mask and the horns. */
  .companion-figure > path { stroke: #050507; }
  .companion-figure > path:nth-of-type(1) { stroke-width: 8; }
  .companion-figure > path:nth-of-type(n+2) { stroke-width: 6; }
  /* Three-quarter view: the mask, horns and face turn toward the right. */
  .companion-figure > :nth-child(n+3) { transform: translateX(9px); }
  .companion-figure > .companion-light { transform: translateX(6px); }
  /* Hand-inked wobble, a dark ink edge, then a faint pale rim so the body reads in dark caves. */
  .companion-figure {
    filter: url(#ink) drop-shadow(0 0 0.8px #050507) drop-shadow(0 0 2.5px rgb(207 227 255 / 55%));
  }
  .companion-light { filter: drop-shadow(0 0 6px #fff4c2); }
  .companion-light.soul { filter: drop-shadow(0 0 8px #cfe3ff); }
`;

/** The wobble of a hand-inked line (small, so the face stays clean). */
const INK_FILTER = `<defs><filter id="ink" x="-10%" y="-10%" width="120%" height="120%">
  <feTurbulence type="fractalNoise" baseFrequency="0.028" numOctaves="2" seed="7" result="noise" />
  <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.6" xChannelSelector="R" yChannelSelector="G" />
</filter></defs>`;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
  for (const frame of FRAMES) {
    const markup = renderToStaticMarkup(
      <Companion
        mood={frame.mood}
        costume={frame.costume ?? 'hollow-knight'}
        entrance={frame.entrance ?? 'none'}
        rtl={false}
      />,
    )
      // A margin around the 200×200 drawing so the glow and the sparkles are not cut off.
      .replace('viewBox="0 0 200 200"', 'viewBox="-10 -10 220 220"')
      .replace('width="140" height="140"', `width="${SIZE}" height="${SIZE}"`)
      .replace('<title>companion</title>', `<title>companion</title>${INK_FILTER}`);
    await page.setContent(`<!doctype html><style>${BASE_CSS}${frame.css ?? ''}</style>${markup}`);
    const file = join(out, `companion-${frame.file}.png`);
    await page.screenshot({ path: file, omitBackground: true });
    console.log(`wrote ${file}`);
  }
} finally {
  await browser.close();
}
