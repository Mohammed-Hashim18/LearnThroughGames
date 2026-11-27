/** Size of one tile in world pixels. The view is 960×540: 26⅔ tiles wide, 15 tiles high. */
export const TILE = 36;
export const ROWS = 15;
export const VIEW_W = 960;
export const VIEW_H = ROWS * TILE;

export const EMPTY = 0;
export const SOLID = 1;
/** A platform you can jump up through and stand on. */
export const ONE_WAY = 2;

export type Theme = 'meadow' | 'cave' | 'ruins';

export interface Section {
  /** First column. */
  from: number;
  theme: Theme;
}

export interface Level {
  cols: number;
  rows: number;
  tiles: Uint8Array;
  start: { col: number; row: number };
  coins: { col: number; row: number }[];
  spikes: { col: number; row: number }[];
  enemies: { col: number; row: number }[];
  /** Invisible markers where enemies turn around. */
  turners: Set<number>;
  benches: { col: number; row: number }[];
  doors: { col: number; row: number }[];
  flag: { col: number; row: number };
  sections: Section[];
}

export function tileAt(level: Level, col: number, row: number): number {
  if (col < 0 || col >= level.cols) return SOLID;
  if (row < 0 || row >= level.rows) return EMPTY;
  return level.tiles[row * level.cols + col] ?? EMPTY;
}

export function sectionAt(level: Level, col: number): number {
  let index = 0;
  level.sections.forEach((s, i) => {
    if (col >= s.from) index = i;
  });
  return index;
}

const key = (col: number, row: number) => row * 1000 + col;
export const turnerKey = key;

/**
 * One short level in three parts (meadow, caves, sky ruins), joined by doors. Built with a few
 * helper calls instead of a text map so it is easy to change. Jumps: about 3 tiles up, 4 across.
 */
export function buildLevel(): Level {
  const cols = 144;
  const tiles = new Uint8Array(cols * ROWS);
  const fill = (c0: number, c1: number, r0: number, r1: number, tile = SOLID) => {
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) tiles[r * cols + c] = tile;
  };
  const ground = (c0: number, c1: number) => fill(c0, c1, 13, 14);
  const level: Level = {
    cols,
    rows: ROWS,
    tiles,
    start: { col: 2, row: 12 },
    coins: [],
    spikes: [],
    enemies: [],
    turners: new Set(),
    benches: [],
    doors: [],
    flag: { col: 141, row: 12 },
    sections: [
      { from: 0, theme: 'meadow' },
      { from: 48, theme: 'cave' },
      { from: 96, theme: 'ruins' },
    ],
  };
  const coins = (row: number, ...columns: number[]) => {
    for (const col of columns) level.coins.push({ col, row });
  };
  const spikes = (row: number, ...columns: number[]) => {
    for (const col of columns) level.spikes.push({ col, row });
  };
  const enemy = (col: number, left: number, right: number) => {
    level.enemies.push({ col, row: 12 });
    level.turners.add(key(left, 12));
    level.turners.add(key(right, 12));
  };

  // ── 1. Meadow ──
  fill(0, 0, 0, 12); // wall at the start
  ground(0, 10);
  ground(13, 37);
  ground(41, 47);
  coins(11, 5, 6, 7);
  coins(10, 11, 12);
  fill(15, 18, 10, 10, ONE_WAY);
  coins(9, 15, 16, 17, 18);
  enemy(21, 19, 25);
  level.benches.push({ col: 27, row: 12 });
  spikes(12, 31, 32);
  fill(35, 35, 12, 12);
  fill(36, 36, 11, 12);
  fill(37, 37, 10, 12);
  coins(8, 38, 40);
  coins(7, 39);
  coins(11, 43, 44);
  level.doors.push({ col: 46, row: 12 });

  // ── 2. Caves ──
  const b = 48;
  fill(b, b + 47, 0, 1); // cave ceiling
  ground(b, b + 6);
  ground(b + 13, b + 32);
  ground(b + 36, b + 47);
  coins(11, b + 3, b + 4);
  fill(b + 9, b + 10, 10, 10, ONE_WAY);
  coins(9, b + 9, b + 10);
  enemy(b + 17, b + 14, b + 21);
  spikes(12, b + 23, b + 24, b + 25);
  fill(b + 22, b + 26, 10, 10, ONE_WAY);
  coins(9, b + 22, b + 23, b + 24, b + 25, b + 26);
  level.benches.push({ col: b + 29, row: 12 });
  coins(10, b + 34);
  enemy(b + 40, b + 37, b + 44);
  level.doors.push({ col: b + 46, row: 12 });

  // ── 3. Sky ruins ──
  const c = 96;
  ground(c, c + 5);
  fill(c + 9, c + 10, 12, 14); // stepping pillars over the chasm
  fill(c + 14, c + 15, 11, 14);
  fill(c + 19, c + 20, 12, 14);
  ground(c + 24, c + 47);
  coins(10, c + 9, c + 10);
  coins(9, c + 14, c + 15);
  coins(10, c + 19, c + 20);
  spikes(12, c + 28, c + 29);
  enemy(c + 33, c + 31, c + 38);
  fill(c + 34, c + 37, 10, 10, ONE_WAY);
  coins(9, c + 34, c + 35, c + 36, c + 37);
  level.benches.push({ col: c + 41, row: 12 });
  fill(c + 47, c + 47, 0, 12); // wall at the end

  return level;
}
