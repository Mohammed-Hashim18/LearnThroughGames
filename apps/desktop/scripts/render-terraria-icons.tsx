/**
 * Renders the Terraria mod's icons from the companion drawing (Companion.tsx), until the final
 * art is made (docs/art/terraria.md). tModLoader shows icon.png (80×80) in the mods list and
 * icon_small.png (30×30) on the main menu; both sit next to build.txt. Run again after changing
 * the drawing:
 *
 *   pnpm --filter @game-learning/desktop render:terraria-icons
 */
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Companion } from '../src/renderer/src/Companion.tsx';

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

const browser = await chromium.launch();
try {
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
