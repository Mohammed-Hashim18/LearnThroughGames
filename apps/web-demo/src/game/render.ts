import { ENEMY_H, ENEMY_W, type Game, GIFT_S, PLAYER_H, PLAYER_W } from './game.ts';
import {
  ONE_WAY,
  ROWS,
  SOLID,
  sectionAt,
  type Theme,
  TILE,
  tileAt,
  VIEW_H,
  VIEW_W,
} from './level.ts';

/** Colours per part of the level. Our own simple shapes: no images, nothing to download. */
const PALETTE: Record<
  Theme,
  { sky: [string, string]; far: string; near: string; block: string; edge: string; top: string }
> = {
  meadow: {
    sky: ['#1d2660', '#0d1230'],
    far: '#232d66',
    near: '#1b3550',
    block: '#2b2747',
    edge: '#3a3560',
    top: '#6cd18a',
  },
  cave: {
    sky: ['#121a2e', '#070a13'],
    far: '#172036',
    near: '#141b2c',
    block: '#232a40',
    edge: '#323b58',
    top: '#7fb4ff',
  },
  ruins: {
    sky: ['#3a2560', '#140f2a'],
    far: '#3a2c66',
    near: '#2a2050',
    block: '#3b3358',
    edge: '#544a7a',
    top: '#e8c46a',
  },
};

const hash = (a: number, b: number) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Draws one frame. `scale` maps the 960×540 view to the canvas pixels. */
export function render(ctx: CanvasRenderingContext2D, game: Game, scale: number) {
  const { level } = game;
  const cam = Math.round(game.camera);
  const t = game.time;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  // The page may be right-to-left (Arabic); numbers drawn in the game stay left-to-right.
  ctx.direction = 'ltr';

  const section = sectionAt(level, Math.floor((cam + VIEW_W / 2) / TILE));
  const theme = level.sections[section]?.theme ?? 'meadow';
  const colors = PALETTE[theme];
  drawSky(ctx, colors, theme, cam, t);

  ctx.save();
  ctx.translate(-cam, 0);
  const first = Math.max(0, Math.floor(cam / TILE) - 1);
  const last = Math.min(level.cols - 1, Math.ceil((cam + VIEW_W) / TILE) + 1);

  drawDecor(ctx, game, first, last);
  for (let c = first; c <= last; c++) {
    const pal = PALETTE[level.sections[sectionAt(level, c)]?.theme ?? 'meadow'];
    for (let r = 0; r < ROWS; r++) {
      const tile = tileAt(level, c, r);
      if (tile === SOLID) drawBlock(ctx, game, c, r, pal);
      else if (tile === ONE_WAY) drawPlank(ctx, c, r, pal);
    }
  }
  for (const s of level.spikes) if (s.col >= first && s.col <= last) drawSpikes(ctx, s.col, s.row);
  level.coins.forEach((coin, i) => {
    if (!game.coinsTaken[i] && coin.col >= first && coin.col <= last) {
      drawCoin(ctx, (coin.col + 0.5) * TILE, (coin.row + 0.5) * TILE, t + i * 0.3);
    }
  });
  for (const e of game.enemies) drawEnemy(ctx, e, t);
  drawPlayer(ctx, game);
  for (const q of game.particles) {
    ctx.globalAlpha = Math.max(0, 1 - q.age / q.life);
    ctx.fillStyle = q.color;
    ctx.beginPath();
    ctx.arc(q.x, q.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  drawGifts(ctx, game);
  for (const popup of game.popups) {
    ctx.globalAlpha = Math.max(0, 1 - popup.age / 1.4);
    ctx.font = '700 20px "Noto Sans Arabic", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(10,12,30,0.8)';
    const y = popup.y - popup.age * 40;
    ctx.strokeText(popup.text, popup.x, y);
    ctx.fillStyle = popup.color;
    ctx.fillText(popup.text, popup.x, y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Door: a soft fade, like a loading screen between two areas.
  if (game.phase === 'door') {
    const k = game.phaseTime / 1.4;
    const alpha = k < 0.3 ? k / 0.3 : k > 0.75 ? Math.max(0, (1 - k) / 0.25) : 1;
    ctx.fillStyle = `rgba(5,6,14,${alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

function drawSky(
  ctx: CanvasRenderingContext2D,
  colors: (typeof PALETTE)[Theme],
  theme: Theme,
  cam: number,
  t: number,
) {
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  sky.addColorStop(0, colors.sky[0]);
  sky.addColorStop(1, colors.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // Stars (or glowing dust in the caves), slowly twinkling.
  for (let i = 0; i < 70; i++) {
    const x = (hash(i, 1) * 2400 - cam * 0.1) % 2400;
    const sx = x < 0 ? x + 2400 : x;
    if (sx > VIEW_W) continue;
    const y = hash(i, 2) * VIEW_H * 0.6;
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.5 + i);
    ctx.fillStyle = theme === 'cave' ? '#7fb4ff' : '#fff4c2';
    ctx.fillRect(sx, y, hash(i, 3) > 0.8 ? 2.5 : 1.5, hash(i, 3) > 0.8 ? 2.5 : 1.5);
  }
  ctx.globalAlpha = 1;

  if (theme !== 'cave') {
    // A big soft moon.
    const moonX = 760 - cam * 0.03;
    const glow = ctx.createRadialGradient(moonX, 110, 10, moonX, 110, 120);
    glow.addColorStop(0, 'rgba(255,244,194,0.35)');
    glow.addColorStop(1, 'rgba(255,244,194,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(moonX - 120, 0, 240, 240);
    ctx.fillStyle = theme === 'ruins' ? '#ffd9a0' : '#fff4c2';
    ctx.beginPath();
    ctx.arc(moonX, 110, 34, 0, Math.PI * 2);
    ctx.fill();
  }

  // Two layers of hills (or rocks) that move slower than the ground.
  hills(ctx, colors.far, cam * 0.2, 300, 70, 0.004, theme === 'cave' ? 1 : 0);
  hills(ctx, colors.near, cam * 0.45, 380, 55, 0.007, theme === 'cave' ? 1 : 0);
}

function hills(
  ctx: CanvasRenderingContext2D,
  color: string,
  offset: number,
  base: number,
  height: number,
  freq: number,
  jagged: number,
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, VIEW_H);
  for (let x = 0; x <= VIEW_W; x += 12) {
    const wx = x + offset;
    let y = base - Math.sin(wx * freq) * height - Math.sin(wx * freq * 2.7 + 1) * height * 0.35;
    if (jagged) y += (hash(Math.floor(wx / 12), 9) - 0.5) * 24;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(VIEW_W, VIEW_H);
  ctx.closePath();
  ctx.fill();
}

/** Lanterns, crystals and grass tufts: small things that make each part feel different. */
function drawDecor(ctx: CanvasRenderingContext2D, game: Game, first: number, last: number) {
  const { level } = game;
  for (let c = first; c <= last; c++) {
    const theme = level.sections[sectionAt(level, c)]?.theme;
    const h = hash(c, 5);
    if (theme === 'cave' && tileAt(level, c, 1) === SOLID && h > 0.55) {
      // Stalactite with a glowing crystal tip.
      const x = c * TILE + TILE / 2;
      const len = 18 + h * 40;
      ctx.fillStyle = '#232a40';
      ctx.beginPath();
      ctx.moveTo(x - 10, 2 * TILE);
      ctx.lineTo(x + 10, 2 * TILE);
      ctx.lineTo(x, 2 * TILE + len);
      ctx.fill();
      ctx.fillStyle = 'rgba(127,180,255,0.8)';
      ctx.beginPath();
      ctx.arc(x, 2 * TILE + len - 4, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (theme === 'ruins' && h > 0.86 && tileAt(level, c, 13) === SOLID) {
      // Broken column in the background.
      ctx.fillStyle = 'rgba(84,74,122,0.55)';
      const height = 60 + h * 90;
      ctx.fillRect(c * TILE + 6, 13 * TILE - height, 22, height);
      ctx.fillRect(c * TILE + 2, 13 * TILE - height, 30, 8);
    }
  }
  // Benches, doors and the flag.
  level.benches.forEach((b, i) => {
    if (b.col >= first && b.col <= last)
      drawBench(ctx, b.col, b.row, game.benchesVisited[i] ?? false, game.time);
  });
  for (const d of level.doors)
    if (d.col >= first - 2 && d.col <= last + 2) drawDoor(ctx, d.col, d.row, game.time);
  const f = level.flag;
  if (f.col >= first - 2 && f.col <= last + 2)
    drawFlag(ctx, f.col, f.row, game.time, game.phase === 'won');
}

function drawBlock(
  ctx: CanvasRenderingContext2D,
  game: Game,
  c: number,
  r: number,
  pal: (typeof PALETTE)[Theme],
) {
  const x = c * TILE;
  const y = r * TILE;
  ctx.fillStyle = pal.block;
  ctx.fillRect(x, y, TILE, TILE);
  // Stones: a few darker and lighter specks so the ground does not look flat.
  ctx.fillStyle = pal.edge;
  if (hash(c, r) > 0.5) ctx.fillRect(x + 6 + hash(r, c) * 14, y + 8 + hash(c + 1, r) * 14, 8, 5);
  if (hash(c, r + 7) > 0.6) ctx.fillRect(x + 4 + hash(r + 3, c) * 18, y + 20, 6, 4);
  const open = r > 0 && tileAt(game.level, c, r - 1) !== SOLID;
  if (open) {
    // Grass / crystal / gold trim on top, with little bumps.
    ctx.fillStyle = pal.top;
    ctx.fillRect(x, y, TILE, 7);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x + 6 + i * 12, y + 7, 4 + hash(c, i) * 2, 0, Math.PI);
      ctx.fill();
    }
  }
  // Soft edge where the ground meets air at the sides.
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  if (tileAt(game.level, c + 1, r) !== SOLID) ctx.fillRect(x + TILE - 4, y, 4, TILE);
  if (tileAt(game.level, c - 1, r) !== SOLID) ctx.fillRect(x, y, 3, TILE);
}

function drawPlank(
  ctx: CanvasRenderingContext2D,
  c: number,
  r: number,
  pal: (typeof PALETTE)[Theme],
) {
  const x = c * TILE;
  const y = r * TILE;
  ctx.fillStyle = '#6b4a2f';
  roundRect(ctx, x + 1, y, TILE - 2, 13, 4);
  ctx.fill();
  ctx.fillStyle = pal.top;
  roundRect(ctx, x + 1, y, TILE - 2, 4, 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(x + TILE / 2 - 1, y + 5, 2, 7);
}

function drawSpikes(ctx: CanvasRenderingContext2D, c: number, r: number) {
  const x = c * TILE;
  const base = (r + 1) * TILE;
  ctx.fillStyle = '#d9dbe8';
  ctx.strokeStyle = '#4a4f6a';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * 12 + 1, base);
    ctx.lineTo(x + i * 12 + 6, base - 18);
    ctx.lineTo(x + i * 12 + 11, base);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawCoin(ctx: CanvasRenderingContext2D, x: number, y: number, t: number) {
  const w = Math.abs(Math.cos(t * 3)) * 9 + 2;
  const bob = Math.sin(t * 2.5) * 2;
  const glow = ctx.createRadialGradient(x, y + bob, 2, x, y + bob, 18);
  glow.addColorStop(0, 'rgba(255,215,106,0.45)');
  glow.addColorStop(1, 'rgba(255,215,106,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 18, y - 18 + bob, 36, 36);
  ctx.fillStyle = '#f4b942';
  ctx.strokeStyle = '#8a5a12';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y + bob, w, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffe7a3';
  ctx.beginPath();
  ctx.ellipse(x - w * 0.25, y + bob - 3, w * 0.3, 3, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: Game['enemies'][number], t: number) {
  if (!e.alive && e.squashed > 0.4) return;
  const x = e.x;
  const y = e.y;
  ctx.save();
  if (!e.alive) {
    ctx.globalAlpha = 1 - e.squashed / 0.4;
    ctx.translate(x + ENEMY_W / 2, y + ENEMY_H);
    ctx.scale(1.3, 0.35);
    ctx.translate(-(x + ENEMY_W / 2), -(y + ENEMY_H));
  }
  // Legs
  ctx.strokeStyle = '#2a1846';
  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const lx = x + 6 + i * 8;
    const swing = Math.sin(t * 14 + i) * 3;
    ctx.beginPath();
    ctx.moveTo(lx, y + ENEMY_H - 4);
    ctx.lineTo(lx + swing, y + ENEMY_H + 1);
    ctx.stroke();
  }
  // Shell
  ctx.fillStyle = '#9b6cf2';
  ctx.strokeStyle = '#2a1846';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(x + ENEMY_W / 2, y + ENEMY_H - 4, ENEMY_W / 2, ENEMY_H - 4, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c9a7ff';
  ctx.beginPath();
  ctx.ellipse(x + ENEMY_W / 2 - 4, y + 7, 6, 3, -0.3, 0, Math.PI * 2);
  ctx.fill();
  // Eyes look where it walks.
  const look = e.vx > 0 ? 3 : -3;
  for (const ex of [x + ENEMY_W / 2 - 5, x + ENEMY_W / 2 + 5]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(ex + look, y + ENEMY_H - 9, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1030';
    ctx.beginPath();
    ctx.arc(ex + look * 1.4, y + ENEMY_H - 9, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The player: a small round "lantern knight" of our own, with a helmet and a golden plume. */
function drawPlayer(ctx: CanvasRenderingContext2D, game: Game) {
  const p = game.player;
  if (game.phase === 'dying') return;
  const blink = game.time < game.safeUntil && Math.floor(game.time * 12) % 2 === 0;
  const cx = p.x + PLAYER_W / 2;
  const feet = p.y + PLAYER_H;
  const moving = Math.abs(p.vx) > 10 && p.onGround;
  const squash = p.sitting ? 0.82 : p.onGround ? 1 - Math.max(0, 0.12 - p.anim) : 1.06;
  const bob = moving ? Math.abs(Math.sin(game.time * 16)) * 2 : 0;

  const shield = game.shieldLeft;
  if (shield > 0) drawShield(ctx, cx, p.y + PLAYER_H / 2, game.time, shield);
  if (blink) ctx.globalAlpha = 0.4;

  ctx.save();
  ctx.translate(cx, feet);
  ctx.scale(p.facing * (2 - squash) ** 0.3, squash);
  ctx.translate(0, -bob);

  // Feet
  ctx.fillStyle = '#1e2a4a';
  const step = moving ? Math.sin(game.time * 16) * 4 : 0;
  ctx.beginPath();
  ctx.ellipse(-6 + step, -2, 5, 3.5, 0, 0, Math.PI * 2);
  ctx.ellipse(6 - step, -2, 5, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Cloak body
  ctx.fillStyle = '#3a6df0';
  ctx.strokeStyle = '#14183a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-12, -4);
  ctx.quadraticCurveTo(-14, -20, 0, -21);
  ctx.quadraticCurveTo(14, -20, 12, -4);
  ctx.quadraticCurveTo(0, 0, -12, -4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#7fa6ff';
  ctx.beginPath();
  ctx.ellipse(2, -10, 5, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Helmet (round, cream) with a dark visor and a golden plume
  ctx.fillStyle = '#f4ecd8';
  ctx.strokeStyle = '#14183a';
  ctx.beginPath();
  ctx.arc(0, -27, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1e2a4a';
  roundRect(ctx, -2, -31, 12, 6, 3);
  ctx.fill();
  ctx.fillStyle = '#fff4c2';
  ctx.fillRect(5, -30, 2, 2);
  ctx.fillStyle = '#f4b942';
  ctx.beginPath();
  ctx.moveTo(-3, -37);
  ctx.quadraticCurveTo(-14, -46, -18, -34 + Math.sin(game.time * 6) * 2);
  ctx.quadraticCurveTo(-10, -38, -3, -35);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** The companion's shield: a glowing bubble that pulses, and blinks when about to end. */
function drawShield(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, left: number) {
  if (left < 1.5 && Math.floor(t * 10) % 2 === 0) return;
  const r = 30 + Math.sin(t * 6) * 2;
  const glow = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 1.5);
  glow.addColorStop(0, 'rgba(143,233,255,0.05)');
  glow.addColorStop(0.6, 'rgba(143,233,255,0.28)');
  glow.addColorStop(1, 'rgba(143,233,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,245,255,0.9)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  // Little sparkles orbiting the bubble.
  ctx.fillStyle = '#fff4c2';
  for (let i = 0; i < 3; i++) {
    const a = t * 2.5 + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBench(ctx: CanvasRenderingContext2D, c: number, r: number, lit: boolean, t: number) {
  const x = c * TILE + TILE / 2;
  const floor = (r + 1) * TILE;
  // Lantern post: lit once the bench is a checkpoint.
  ctx.fillStyle = '#4a3a2a';
  ctx.fillRect(x + 26, floor - 58, 4, 58);
  if (lit) {
    const glow = ctx.createRadialGradient(x + 28, floor - 62, 2, x + 28, floor - 62, 40);
    glow.addColorStop(0, `rgba(255,214,120,${0.55 + Math.sin(t * 3) * 0.1})`);
    glow.addColorStop(1, 'rgba(255,214,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 12, floor - 102, 80, 80);
  }
  ctx.fillStyle = lit ? '#ffd76a' : '#6b6f86';
  roundRect(ctx, x + 21, floor - 70, 14, 14, 4);
  ctx.fill();
  // Bench
  ctx.fillStyle = '#8a5a34';
  ctx.strokeStyle = '#3b2414';
  ctx.lineWidth = 2;
  roundRect(ctx, x - 24, floor - 20, 48, 7, 3);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, x - 24, floor - 36, 48, 6, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#5e3b20';
  ctx.fillRect(x - 20, floor - 30, 4, 30);
  ctx.fillRect(x + 16, floor - 30, 4, 30);
}

function drawDoor(ctx: CanvasRenderingContext2D, c: number, r: number, t: number) {
  const x = c * TILE + TILE / 2;
  const floor = (r + 1) * TILE;
  const w = 46;
  const h = 78;
  const glow = ctx.createLinearGradient(0, floor - h, 0, floor);
  glow.addColorStop(0, `rgba(255,224,150,${0.75 + Math.sin(t * 2) * 0.1})`);
  glow.addColorStop(1, 'rgba(255,170,90,0.35)');
  // Stone arch
  ctx.fillStyle = '#4b4468';
  ctx.beginPath();
  ctx.moveTo(x - w / 2 - 8, floor);
  ctx.lineTo(x - w / 2 - 8, floor - h + 10);
  ctx.arc(x, floor - h + 10, w / 2 + 8, Math.PI, 0);
  ctx.lineTo(x + w / 2 + 8, floor);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, floor);
  ctx.lineTo(x - w / 2, floor - h + 10);
  ctx.arc(x, floor - h + 10, w / 2, Math.PI, 0);
  ctx.lineTo(x + w / 2, floor);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e8c46a';
  ctx.beginPath();
  ctx.arc(x, floor - h - 8, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawFlag(ctx: CanvasRenderingContext2D, c: number, r: number, t: number, won: boolean) {
  const x = c * TILE + TILE / 2;
  const floor = (r + 1) * TILE;
  ctx.fillStyle = '#d9dbe8';
  ctx.fillRect(x - 2, floor - 130, 4, 130);
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.arc(x, floor - 132, 6, 0, Math.PI * 2);
  ctx.fill();
  const top = floor - 126;
  ctx.fillStyle = won ? '#6cd18a' : '#f4b942';
  ctx.beginPath();
  ctx.moveTo(x + 2, top);
  for (let i = 0; i <= 10; i++) {
    ctx.lineTo(x + 2 + i * 5, top + Math.sin(t * 5 + i * 0.6) * 3);
  }
  for (let i = 10; i >= 0; i--) {
    ctx.lineTo(x + 2 + i * 5, top + 30 - i * 1.2 + Math.sin(t * 5 + i * 0.6) * 3);
  }
  ctx.closePath();
  ctx.fill();
  // A star on the flag
  ctx.fillStyle = '#fff4c2';
  star(ctx, x + 22, top + 14, 6);
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/**
 * The companion's powers on their way: a glowing orb arcs from the companion to the player,
 * leaving a short trail, then bursts on them (the burst is the game's particles).
 */
function drawGifts(ctx: CanvasRenderingContext2D, game: Game) {
  const b = game.buddy;
  const p = game.player;
  const px = p.x + PLAYER_W / 2;
  const py = p.y + PLAYER_H / 2;
  for (const gift of game.gifts) {
    for (let k = 4; k >= 0; k--) {
      const u = Math.max(0, gift.age / GIFT_S - k * 0.06);
      const e = u * u * (3 - 2 * u);
      const x = b.x + (px - b.x) * e;
      // A little arc upwards on the way.
      const y = b.y + (py - b.y) * e - Math.sin(Math.PI * e) * 26;
      ctx.globalAlpha = k === 0 ? 1 : 0.35 - k * 0.06;
      ctx.shadowColor = gift.color;
      ctx.shadowBlur = k === 0 ? 18 : 0;
      ctx.fillStyle = k === 0 ? '#ffffff' : gift.color;
      ctx.beginPath();
      ctx.arc(x, y, k === 0 ? 5 : 6 - k, 0, Math.PI * 2);
      ctx.fill();
      if (k === 0) {
        ctx.fillStyle = gift.color;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}
