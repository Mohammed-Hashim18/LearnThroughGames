/**
 * Draws the Hollow Knight question card's ornaments (an original drawing in the game's style:
 * thin pale lines, fleurs, curls) and renders them to transparent PNGs that the mod embeds
 * (integrations/hollow-knight/art/card-*.png). The preview (scripts/hk-card-preview.html) uses
 * the same PNGs. Run again after changing a drawing:
 *
 *   node scripts/hk-card-art.mjs
 */
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'integrations/hollow-knight/art');
// Playwright is a dev dependency of the desktop app.
const { chromium } = createRequire(join(root, 'apps/desktop/package.json'))('@playwright/test');

const LINE = '#eef0f4';
const glow = (id, deviation, opacity) => `
  <filter id="${id}" color-interpolation-filters="sRGB" x="-20%" y="-50%" width="140%" height="200%">
    <feGaussianBlur in="SourceAlpha" stdDeviation="${deviation}" result="blur"/>
    <feFlood flood-color="#ffffff" flood-opacity="${opacity}"/>
    <feComposite in2="blur" operator="in" result="halo"/>
    <feMerge><feMergeNode in="halo"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>`;

/** One half of the fleur (the right side); the left side is its mirror image. */
const fleurHalf = `
  <path d="M206 50 C222 50 230 36 246 33 C262 30 272 40 266 49 C261 56 250 52 253 45 C255 41 260 41 261 44"
        fill="none" stroke="${LINE}" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M204 57 C226 61 246 61 268 58 C300 54 340 53 396 52.4 L396 53.6 C340 54.6 300 56 268 60.5 C246 63.5 226 63 204 59.5 Z"
        fill="${LINE}"/>
  <path d="M209 43 C214 34 222 26 233 22 C226 28 220 35 214 44 Z" fill="${LINE}"/>
  <circle cx="281" cy="57" r="2.2" fill="${LINE}"/>`;

/** The fleur on top of the card: a spike and two scrolls that thin out into long lines. */
const fleur = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 80" width="800" height="160">
  <defs>${glow('g', 2.2, 0.55)}</defs>
  <g filter="url(#g)">
    <path d="M200 4 C205 18 211 32 200 50 C189 32 195 18 200 4 Z" fill="${LINE}"/>
    <path d="M200 16 C202 25 204 33 200 42 C196 33 198 25 200 16 Z" fill="#0b0d12"/>
    <circle cx="200" cy="59" r="3.4" fill="${LINE}"/>
    <path d="M194 66 L200 74 L206 66 L200 70 Z" fill="${LINE}"/>
    ${fleurHalf}
    <g transform="translate(400 0) scale(-1 1)">${fleurHalf}</g>
  </g>
</svg>`;

/** The bottom ornament: smaller and calmer, a drop pointing down between two curls. */
const fleurBottomHalf = `
  <path d="M207 22 C220 22 228 32 241 34 C254 36 262 28 256 21 C251 16 243 20 246 25"
        fill="none" stroke="${LINE}" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M206 17 C230 14 250 15 276 18 C306 21 340 22 396 22.4 L396 23.6 C340 24 306 23.5 276 20.5 C250 17.6 230 16.6 206 19.5 Z"
        fill="${LINE}"/>`;
const fleurBottom = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 56" width="800" height="112">
  <defs>${glow('g', 2.2, 0.5)}</defs>
  <g filter="url(#g)">
    <path d="M200 50 C204 40 208 30 200 16 C192 30 196 40 200 50 Z" fill="${LINE}"/>
    <circle cx="200" cy="9" r="3" fill="${LINE}"/>
    ${fleurBottomHalf}
    <g transform="translate(400 0) scale(-1 1)">${fleurBottomHalf}</g>
  </g>
</svg>`;

/**
 * The card's frame, drawn for 9-slice scaling: 160 x 160 with 48-pixel corners (the mod and
 * the preview stretch the middle). A dark, slightly blue translucent fill with soft edges, a thin
 * pale line with a hairline inside it, and a small curl in each corner.
 */
const corner = `
  <path d="M14 60 L14 36 C14 23 23 14 36 14 L60 14" fill="none" stroke="${LINE}" stroke-width="1.6"/>
  <path d="M19.5 60 L19.5 44 C19.5 30 30 19.5 44 19.5 L60 19.5" fill="none" stroke="${LINE}" stroke-opacity="0.3" stroke-width="1"/>
  <path d="M25 46 C25 34 31 26 40 25 C46 24.4 48.5 30 44.6 32.6 C41.6 34.6 38.2 31.6 40.4 29.2" fill="none" stroke="${LINE}" stroke-width="1.4" stroke-linecap="round"/>
  <path d="M46 25 C40.5 25.6 36 27.6 33 31" fill="none" stroke="${LINE}" stroke-width="1" stroke-linecap="round" opacity="0.7"/>
  <path d="M18.5 18.5 L22 15 L25.5 18.5 L22 22 Z" fill="${LINE}"/>`;
const frame = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="320" height="320">
  <defs>
    <filter id="soft" color-interpolation-filters="sRGB" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.2"/></filter>
    ${glow('g', 1.2, 0.4)}
  </defs>
  <rect x="7" y="7" width="146" height="146" rx="6" fill="#070910" fill-opacity="0.9" filter="url(#soft)"/>
  <g filter="url(#g)" opacity="0.92">
    <path d="M60 14 L100 14 M60 146 L100 146 M14 60 L14 100 M146 60 L146 100" stroke="${LINE}" stroke-width="1.6"/>
    <path d="M60 19.5 L100 19.5 M60 140.5 L100 140.5 M19.5 60 L19.5 100 M140.5 60 L140.5 100" stroke="${LINE}" stroke-opacity="0.3" stroke-width="1"/>
    ${corner}
    <g transform="translate(160 0) scale(-1 1)">${corner}</g>
    <g transform="translate(0 160) scale(1 -1)">${corner}</g>
    <g transform="translate(160 160) scale(-1 -1)">${corner}</g>
  </g>
</svg>`;

/** The pointer beside the chosen line (pointing right; the mod mirrors it for Arabic). */
const pointer = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 24" width="96" height="48">
  <defs>${glow('g', 1.3, 0.6)}</defs>
  <g filter="url(#g)" fill="${LINE}">
    <path d="M46 12 C38 8.2 30 7 22 8.6 C25.5 10.2 27.2 11.2 28 12 C27.2 12.8 25.5 13.8 22 15.4 C30 17 38 15.8 46 12 Z"/>
    <path d="M21 12 C16 12 12.5 8.5 13.2 5.6 C13.8 3.4 16.8 3.6 17 5.6 C17.1 6.9 15.9 7.5 15 7" fill="none" stroke="${LINE}" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M21 12 C16 12 12.5 15.5 13.2 18.4 C13.8 20.6 16.8 20.4 17 18.4 C17.1 17.1 15.9 16.5 15 17" fill="none" stroke="${LINE}" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M3 12 L6.5 9.5 L10 12 L6.5 14.5 Z"/>
    <rect x="9" y="11.4" width="13" height="1.2"/>
  </g>
</svg>`;

/** A thin line under the title: it fades out at both ends, a small diamond in the middle. */
const divider = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 16" width="800" height="32">
  <defs>
    <linearGradient id="l" x1="0" x2="1">
      <stop offset="0" stop-color="${LINE}" stop-opacity="0"/>
      <stop offset="0.5" stop-color="${LINE}" stop-opacity="0.85"/>
      <stop offset="1" stop-color="${LINE}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="10" y="7.5" width="380" height="1" fill="url(#l)"/>
  <path d="M200 3 L205 8 L200 13 L195 8 Z" fill="${LINE}"/>
  <circle cx="186" cy="8" r="1.6" fill="${LINE}"/>
  <circle cx="214" cy="8" r="1.6" fill="${LINE}"/>
</svg>`;

/** A soft white glow; tinted when drawn (the chosen line, the right answer, text behind banners). */
const glowArt = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 64" width="256" height="64">
  <defs>
    <radialGradient id="r" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#fff" stop-opacity="1"/>
      <stop offset="0.45" stop-color="#fff" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="256" height="64" fill="url(#r)"/>
</svg>`;

export const ART = {
  'card-frame': frame,
  'card-fleur-top': fleur,
  'card-fleur-bottom': fleurBottom,
  'card-pointer': pointer,
  'card-divider': divider,
  'card-glow': glowArt,
};

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, svg] of Object.entries(ART)) {
    const width = Number(/width="(\d+)"/.exec(svg)?.[1]);
    const height = Number(/height="(\d+)"/.exec(svg)?.[1]);
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.trim()}</body></html>`,
    );
    await page.locator('svg').screenshot({ path: join(out, `${name}.png`), omitBackground: true });
    console.log(`${name}.png ${width}x${height}`);
  }
  await browser.close();
}
