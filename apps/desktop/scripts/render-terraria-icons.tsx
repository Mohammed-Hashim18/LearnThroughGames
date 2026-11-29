/**
 * Renders the Terraria mod's pictures from the companion drawing (Companion.tsx), until the final
 * art is made (docs/art/terraria.md):
 * - icon.png (80×80, the mods list) and icon_small.png (30×30, the main menu), next to build.txt;
 * - Companion/<mood>.png (40×40): the companion that floats next to the player in the world.
 * Run again after changing the drawing:
 *
 *   pnpm --filter @game-learning/desktop render:terraria-icons
 */
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Companion, type Mood } from '../src/renderer/src/Companion.tsx';

const out = resolve(import.meta.dirname, '../../../integrations/terraria/GameLearning');

const ICONS = [
  // A night-sky tile with a strip of grass and dirt, like a Terraria block, and the companion.
  { file: 'icon.png', size: 80, background: true },
  // Too small for a scene: the companion alone.
  { file: 'icon_small.png', size: 30, background: false },
];

const CSS = `
  html, body { margin: 0; background: transparent; }
  .icon { position: relative; overflow: hidden; }
  .bg { position: absolute; inset: 0; border-radius: 10%;
    background: linear-gradient(#1b2347 0%, #2c3a6e 62%, #3f9b3a 62%, #3f9b3a 70%, #7a5232 70%); }
  .bg::after { content: ''; position: absolute; left: 0; right: 0; top: 70%; height: 4%;
    background: #2e7a2b; }
  svg { position: absolute; display: block; }
  .companion-shadow { display: none; }
  .companion-figure > path { stroke-width: 9; }
  .companion-light { filter: drop-shadow(0 0 6px #fff4c2); }
`;

/** The companion's moods in the world (blink: idle with the eyes shut). */
const MOODS: { file: string; mood: Mood; css?: string }[] = [
  { file: 'Idle', mood: 'idle' },
  {
    file: 'Blink',
    mood: 'idle',
    css: '.companion-eyes{transform-box:fill-box;transform-origin:center;transform:scaleY(0.12)}',
  },
  { file: 'Happy', mood: 'happy' },
  { file: 'Sad', mood: 'sad' },
  { file: 'Thinking', mood: 'thinking' },
  { file: 'Cheering', mood: 'cheering' },
];
const SPRITE = 40;

const browser = await chromium.launch();
try {
  for (const sprite of MOODS) {
    const page = await browser.newPage({ viewport: { width: SPRITE, height: SPRITE } });
    const markup = renderToStaticMarkup(
      <Companion mood={sprite.mood} costume="general" entrance="none" rtl={false} />,
    )
      .replace('viewBox="0 0 200 200"', 'viewBox="-10 -10 220 220"')
      .replace('width="140" height="140"', `width="${SPRITE}" height="${SPRITE}"`);
    await page.setContent(
      `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}.companion-shadow{display:none}.companion-figure>path{stroke-width:10}${sprite.css ?? ''}</style>${markup}`,
    );
    const file = join(out, 'Companion', `${sprite.file}.png`);
    mkdirSync(dirname(file), { recursive: true });
    await page.screenshot({ path: file, omitBackground: true });
    console.log(`wrote ${file}`);
    await page.close();
  }
  for (const icon of ICONS) {
    const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } });
    // The companion fills the tile; with a background it sits a little above the grass.
    const drawn = icon.background ? Math.round(icon.size * 0.86) : icon.size;
    const left = Math.round((icon.size - drawn) / 2);
    const top = icon.background ? Math.round(icon.size * 0.02) : 0;
    const markup = renderToStaticMarkup(
      <Companion mood="happy" costume="general" entrance="none" rtl={false} />,
    )
      .replace('viewBox="0 0 200 200"', 'viewBox="-4 -4 208 208"')
      .replace(
        'width="140" height="140"',
        `width="${drawn}" height="${drawn}" style="left:${left}px;top:${top}px"`,
      );
    await page.setContent(
      `<!doctype html><style>${CSS}</style><div class="icon" style="width:${icon.size}px;height:${icon.size}px">${icon.background ? '<div class="bg"></div>' : ''}${markup}</div>`,
    );
    const file = join(out, icon.file);
    await page.screenshot({ path: file, omitBackground: true });
    console.log(`wrote ${file}`);
    await page.close();
  }
} finally {
  await browser.close();
}
