import { EFFECTS, type EffectTarget } from '../effects.ts';
import {
  buildLevel,
  type Level,
  ONE_WAY,
  ROWS,
  SOLID,
  sectionAt,
  TILE,
  tileAt,
  turnerKey,
  VIEW_H,
  VIEW_W,
} from './level.ts';

// Movement tuned for a friendly feel: a jump is about 3 tiles high and 4 tiles long.
const GRAVITY = 2000;
const JUMP_V = 700;
const RUN = 230;
const ACCEL_GROUND = 2600;
const ACCEL_AIR = 1700;
const MAX_FALL = 900;
const COYOTE = 0.1;
const JUMP_BUFFER = 0.12;
const STEP = 1 / 120;

const PLAYER_W = 24;
const PLAYER_H = 30;
const ENEMY_W = 28;
const ENEMY_H = 20;
const ENEMY_SPEED = 55;

export const START_HEARTS = 3;
export const MAX_HEARTS = 5;
const DYING_S = 0.7;
const DOOR_S = 1.4;
const SAFE_AFTER_RESPAWN_S = 1.2;

export interface Input {
  left: boolean;
  right: boolean;
  jump: boolean;
  down: boolean;
}

export type GameEvent =
  | { type: 'died' }
  | { type: 'rested'; bench: number }
  | { type: 'loading'; section: number }
  | { type: 'won' };

export type Phase = 'playing' | 'dying' | 'door' | 'won';

export interface Hud {
  hearts: number;
  coins: number;
  shield: number;
  section: number;
  phase: Phase;
  sitting: boolean;
  /** Standing at a bench (the page shows "↓ sit"). */
  atBench: boolean;
}

export interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  facing: 1 | -1;
  sitting: boolean;
  /** Seconds since the last jump/landing, for the drawing. */
  anim: number;
}

export interface Enemy {
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  alive: boolean;
  /** Seconds since it was stomped (it flattens, then disappears). */
  squashed: number;
}

export interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: string;
}

const overlap = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * The little platformer's rules: movement, enemies, coins, benches, doors and rewards. No DOM:
 * it runs in tests as well as in the page (render.ts draws it). The page pauses it while a
 * question is open.
 */
/**
 * The companion in the world, like in the Hollow Knight mod: it flies in from above, then
 * floats beside the player's shoulder (behind them, a little late, bobbing). Center point.
 */
export interface Buddy {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** A power the companion sends: a glowing orb flies from it to the player. */
export interface Gift {
  age: number;
  color: string;
}

/** How long a gift orb takes to reach the player. */
export const GIFT_S = 0.45;

export class Game implements EffectTarget {
  readonly level: Level;
  player!: Player;
  enemies: Enemy[] = [];
  coinsTaken: boolean[] = [];
  benchesVisited: boolean[] = [];
  doorsUsed: boolean[] = [];
  popups: Popup[] = [];
  particles: Particle[] = [];
  buddy: Buddy = { x: 0, y: -80, vx: 0, vy: 0 };
  gifts: Gift[] = [];
  hearts = START_HEARTS;
  coins = 0;
  /** Game time in seconds (stops while paused). */
  time = 0;
  shieldUntil = 0;
  safeUntil = 0;
  phase: Phase = 'playing';
  phaseTime = 0;
  camera = 0;
  paused = false;
  checkpoint = { x: 0, y: 0 };
  sectionStart = { x: 0, y: 0 };
  deaths = 0;
  #listeners = new Set<(event: GameEvent) => void>();
  #input: Input = { left: false, right: false, jump: false, down: false };
  #jumpHeld = false;
  #jumpBuffer = 0;
  #coyote = 0;
  #downHeld = false;
  #accumulator = 0;

  constructor(level: Level = buildLevel()) {
    this.level = level;
    this.reset();
  }

  /** Back to the start of the level (keeps nothing but the learning progress elsewhere). */
  reset() {
    const { level } = this;
    this.checkpoint = this.#spot(level.start.col, level.start.row);
    this.sectionStart = { ...this.checkpoint };
    this.player = this.#newPlayer(this.checkpoint);
    this.enemies = level.enemies.map((e) => ({
      x: e.col * TILE + (TILE - ENEMY_W) / 2,
      y: (e.row + 1) * TILE - ENEMY_H,
      vx: -ENEMY_SPEED,
      vy: 0,
      onGround: true,
      alive: true,
      squashed: 0,
    }));
    this.coinsTaken = level.coins.map(() => false);
    this.benchesVisited = level.benches.map(() => false);
    this.doorsUsed = level.doors.map(() => false);
    this.popups = [];
    this.particles = [];
    this.gifts = [];
    // Above the view: it flies down to the player when play starts.
    this.buddy = { x: this.player.x + PLAYER_W / 2 - 60, y: -80, vx: 0, vy: 0 };
    this.hearts = START_HEARTS;
    this.coins = 0;
    this.time = 0;
    this.shieldUntil = 0;
    this.safeUntil = 0;
    this.phase = 'playing';
    this.phaseTime = 0;
    this.deaths = 0;
    this.camera = 0;
  }

  on(listener: (event: GameEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Keys held right now. A jump counts once per press. */
  setInput(input: Input) {
    if (input.jump && !this.#jumpHeld) this.#jumpBuffer = JUMP_BUFFER;
    this.#jumpHeld = input.jump;
    this.#input = input;
  }

  /** Pause for a question; on resume, keys must be pressed again (no jump from the answer key). */
  setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused) {
      this.#input = { left: false, right: false, jump: false, down: false };
      this.#jumpHeld = true;
      this.#downHeld = true;
      this.#jumpBuffer = 0;
      this.#accumulator = 0;
    }
  }

  get shieldLeft() {
    return Math.max(0, this.shieldUntil - this.time);
  }

  hud(): Hud {
    return {
      hearts: this.hearts,
      coins: this.coins,
      shield: Math.ceil(this.shieldLeft),
      section: sectionAt(this.level, Math.floor(this.#centerX() / TILE)),
      phase: this.phase,
      sitting: this.player.sitting,
      atBench: this.#benchHere() >= 0,
    };
  }

  /** Rewards from right answers (the engine sends them as effects). */
  applyEffect(name: string, amount: number): 'applied' | 'rejected' | 'failed' {
    const p = this.player;
    if (name === EFFECTS.coins) {
      this.coins += amount;
      this.#gift('#ffd76a');
      this.#popup(`+${amount}`, '#ffd76a', 0);
      return 'applied';
    }
    if (name === EFFECTS.heart) {
      this.hearts = Math.min(MAX_HEARTS, this.hearts + amount);
      this.#gift('#ff7a8a');
      this.#popup(`+${amount} ♥`, '#ff7a8a', -16);
      return 'applied';
    }
    if (name === EFFECTS.shield) {
      this.shieldUntil = Math.max(this.shieldUntil, this.time) + amount;
      this.#gift('#8fe9ff');
      this.#burst(p.x + PLAYER_W / 2, p.y + PLAYER_H / 2, '#8fe9ff', 18);
      return 'applied';
    }
    return 'rejected';
  }

  /** Advances by real elapsed seconds (fixed physics steps inside). */
  update(seconds: number) {
    if (this.paused) return;
    this.#accumulator = Math.min(this.#accumulator + seconds, 0.25);
    while (this.#accumulator >= STEP) {
      this.#accumulator -= STEP;
      this.#step(STEP);
      if (this.paused) break;
    }
  }

  // ── Test and screenshot helpers ──

  /** Puts the player at a column (standing on the ground there). */
  teleport(col: number, row = 12) {
    this.player = this.#newPlayer(this.#spot(col, row));
    this.camera = this.#cameraTarget();
  }

  /** Ends this life at once (as if hit). */
  kill() {
    if (this.phase === 'playing') this.#die();
  }

  #step(dt: number) {
    this.time += dt;
    this.phaseTime += dt;
    this.#updateEffects(dt);
    this.#updateBuddy(dt);
    if (this.phase === 'dying') {
      if (this.phaseTime >= DYING_S) this.#respawn();
      return;
    }
    if (this.phase === 'door') {
      if (this.phaseTime >= DOOR_S) {
        this.phase = 'playing';
        this.phaseTime = 0;
      }
      return;
    }
    if (this.phase === 'won') return;
    this.#updatePlayer(dt);
    this.#updateEnemies(dt);
    this.#collide();
    this.camera += (this.#cameraTarget() - this.camera) * Math.min(1, dt * 8);
  }

  #updatePlayer(dt: number) {
    const p = this.player;
    const input = this.#input;
    p.anim += dt;

    // Sitting at a bench: stand up with any move.
    if (p.sitting) {
      if (input.left || input.right || this.#jumpBuffer > 0) p.sitting = false;
      else {
        p.vx = 0;
        this.#downHeld = input.down;
        return;
      }
    }
    const bench = this.#benchHere();
    if (input.down && !this.#downHeld && bench >= 0 && p.onGround) this.#sit(bench);
    this.#downHeld = input.down;
    if (p.sitting) return;

    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const accel = p.onGround ? ACCEL_GROUND : ACCEL_AIR;
    if (dir !== 0) {
      p.vx += dir * accel * dt;
      p.vx = Math.max(-RUN, Math.min(RUN, p.vx));
      p.facing = dir > 0 ? 1 : -1;
    } else {
      const slow = accel * dt;
      p.vx = Math.abs(p.vx) <= slow ? 0 : p.vx - Math.sign(p.vx) * slow;
    }

    this.#coyote = p.onGround ? COYOTE : this.#coyote - dt;
    this.#jumpBuffer -= dt;
    if (this.#jumpBuffer > 0 && this.#coyote > 0) {
      p.vy = -JUMP_V;
      p.onGround = false;
      this.#coyote = 0;
      this.#jumpBuffer = 0;
      p.anim = 0;
    }
    // A short tap makes a short hop.
    if (!input.jump && p.vy < -JUMP_V * 0.45) p.vy = -JUMP_V * 0.45;

    p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL);
    this.#moveX(p, PLAYER_W, PLAYER_H, p.vx * dt);
    const wasOnGround = p.onGround;
    p.onGround = false;
    this.#moveY(p, PLAYER_W, PLAYER_H, p.vy * dt);
    if (p.onGround && !wasOnGround) p.anim = 0;

    if (p.y > ROWS * TILE + 40) this.#die();
  }

  #updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (!e.alive) {
        e.squashed += dt;
        continue;
      }
      const speed = e.vx;
      e.vy = Math.min(e.vy + GRAVITY * dt, MAX_FALL);
      this.#moveX(e, ENEMY_W, ENEMY_H, speed * dt);
      const blocked = e.vx === 0;
      e.onGround = false;
      this.#moveY(e, ENEMY_W, ENEMY_H, e.vy * dt);
      const ahead = speed > 0 ? e.x + ENEMY_W + 1 : e.x - 1;
      const col = Math.floor(ahead / TILE);
      const row = Math.floor((e.y + ENEMY_H - 1) / TILE);
      const noFloor = e.onGround && tileAt(this.level, col, row + 1) === 0;
      const marker = this.level.turners.has(turnerKey(col, row));
      e.vx = blocked || noFloor || marker ? -speed : speed;
      if (e.y > ROWS * TILE + 40) e.alive = false;
    }
  }

  #collide() {
    const p = this.player;
    const box = { x: p.x, y: p.y, w: PLAYER_W, h: PLAYER_H };
    const shielded = this.shieldLeft > 0;

    this.level.coins.forEach((coin, i) => {
      if (this.coinsTaken[i]) return;
      const c = { x: coin.col * TILE + 8, y: coin.row * TILE + 8, w: TILE - 16, h: TILE - 16 };
      if (!overlap(box, c)) return;
      this.coinsTaken[i] = true;
      this.coins++;
      this.#burst(c.x + c.w / 2, c.y + c.h / 2, '#ffd76a', 6);
    });

    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (!overlap(box, { x: e.x, y: e.y, w: ENEMY_W, h: ENEMY_H })) continue;
      const stomp = p.vy > 0 && p.y + PLAYER_H - e.y < 16;
      if (stomp || shielded) {
        e.alive = false;
        this.coins++;
        this.#burst(e.x + ENEMY_W / 2, e.y + ENEMY_H / 2, shielded ? '#8fe9ff' : '#c9a7ff', 12);
        if (stomp) p.vy = -JUMP_V * 0.6;
      } else if (this.time >= this.safeUntil) {
        this.#die();
        return;
      }
    }

    for (const s of this.level.spikes) {
      const hit = { x: s.col * TILE + 4, y: s.row * TILE + TILE * 0.5, w: TILE - 8, h: TILE * 0.5 };
      if (!overlap(box, hit)) continue;
      if (shielded) {
        p.vy = -JUMP_V * 0.7;
        p.onGround = false;
        this.#burst(p.x + PLAYER_W / 2, p.y + PLAYER_H, '#8fe9ff', 8);
      } else if (this.time >= this.safeUntil) {
        this.#die();
        return;
      }
    }

    // A bench reached for the first time: the knight sits down (checkpoint + a short lesson).
    const bench = this.#benchHere();
    if (bench >= 0 && p.onGround && !this.benchesVisited[bench]) {
      this.benchesVisited[bench] = true;
      this.#sit(bench);
    }

    this.level.doors.forEach((door, i) => {
      const x = this.#centerX();
      if (this.doorsUsed[i] || x < (door.col + 0.5) * TILE || x > (door.col + 2) * TILE) return;
      this.doorsUsed[i] = true;
      this.checkpoint = this.#spot(door.col + 2, door.row);
      this.sectionStart = { ...this.checkpoint };
      this.player = { ...this.#newPlayer(this.checkpoint), facing: 1 };
      this.phase = 'door';
      this.phaseTime = 0;
      this.#emit({ type: 'loading', section: i + 1 });
    });

    if (this.#centerX() >= (this.level.flag.col + 0.3) * TILE && this.phase === 'playing') {
      this.phase = 'won';
      this.phaseTime = 0;
      this.#burst(p.x + PLAYER_W / 2, p.y, '#ffd76a', 30);
      this.#emit({ type: 'won' });
    }
  }

  #sit(bench: number) {
    const p = this.player;
    const spot = this.level.benches[bench];
    if (!spot) return;
    p.sitting = true;
    p.vx = 0;
    p.x = spot.col * TILE + (TILE - PLAYER_W) / 2;
    this.checkpoint = this.#spot(spot.col, spot.row);
    this.#emit({ type: 'rested', bench });
  }

  #die() {
    const p = this.player;
    this.phase = 'dying';
    this.phaseTime = 0;
    this.deaths++;
    this.#burst(p.x + PLAYER_W / 2, Math.min(p.y, ROWS * TILE - 20) + PLAYER_H / 2, '#f4ecd8', 16);
  }

  #respawn() {
    this.hearts--;
    // Out of hearts: back to the start of this part, with full hearts. No other penalty.
    const at = this.hearts <= 0 ? this.sectionStart : this.checkpoint;
    if (this.hearts <= 0) this.hearts = START_HEARTS;
    this.player = this.#newPlayer(at);
    this.safeUntil = this.time + SAFE_AFTER_RESPAWN_S;
    this.phase = 'playing';
    this.phaseTime = 0;
    this.camera = this.#cameraTarget();
    this.#emit({ type: 'died' });
  }

  #updateEffects(dt: number) {
    for (const popup of this.popups) popup.age += dt;
    this.popups = this.popups.filter((p) => p.age < 1.4);
    for (const q of this.particles) {
      q.age += dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vy += 500 * dt;
    }
    this.particles = this.particles.filter((q) => q.age < q.life);
    // A gift that reached the player bursts on them.
    const p = this.player;
    for (const gift of this.gifts) {
      gift.age += dt;
      if (gift.age >= GIFT_S) this.#burst(p.x + PLAYER_W / 2, p.y + PLAYER_H / 2, gift.color, 14);
    }
    this.gifts = this.gifts.filter((g) => g.age < GIFT_S);
  }

  /** A spring towards a spot behind the player's shoulder: it lags, overshoots a little, bobs. */
  #updateBuddy(dt: number) {
    const p = this.player;
    const b = this.buddy;
    const tx = p.x + PLAYER_W / 2 - p.facing * 34;
    // It never follows the player down a pit: it waits at the edge of the view, in sight.
    const ty = Math.min(p.y - 24, VIEW_H - 90) + Math.sin(this.time * 2.4) * 5;
    b.vx += ((tx - b.x) * 28 - b.vx * 8.5) * dt;
    b.vy += ((ty - b.y) * 28 - b.vy * 8.5) * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }

  #gift(color: string) {
    this.gifts.push({ age: 0, color });
  }

  #benchHere(): number {
    const p = this.player;
    return this.level.benches.findIndex(
      (b) =>
        Math.abs(this.#centerX() - (b.col + 0.5) * TILE) < TILE * 0.8 &&
        Math.abs(p.y + PLAYER_H - (b.row + 1) * TILE) < 4,
    );
  }

  #centerX() {
    return this.player.x + PLAYER_W / 2;
  }

  #cameraTarget() {
    const max = this.level.cols * TILE - VIEW_W;
    return Math.max(0, Math.min(max, this.#centerX() - VIEW_W * 0.4));
  }

  #spot(col: number, row: number) {
    return { x: col * TILE + (TILE - PLAYER_W) / 2, y: (row + 1) * TILE - PLAYER_H };
  }

  #newPlayer(at: { x: number; y: number }): Player {
    return {
      x: at.x,
      y: at.y,
      vx: 0,
      vy: 0,
      onGround: true,
      facing: 1,
      sitting: false,
      anim: 0,
    };
  }

  #popup(text: string, color: string, offset: number) {
    const p = this.player;
    this.popups.push({ x: p.x + PLAYER_W / 2, y: p.y - 10 + offset, text, color, age: 0 });
  }

  #burst(x: number, y: number, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + i;
      const speed = 80 + ((i * 37) % 120);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 120,
        age: 0,
        life: 0.5 + ((i * 13) % 30) / 100,
        color,
      });
    }
  }

  #emit(event: GameEvent) {
    for (const listener of [...this.#listeners]) listener(event);
  }

  #moveX(body: { x: number; y: number; vx: number }, w: number, h: number, dx: number) {
    body.x += dx;
    const top = Math.floor(body.y / TILE);
    const bottom = Math.floor((body.y + h - 0.01) / TILE);
    if (dx > 0) {
      const col = Math.floor((body.x + w) / TILE);
      for (let r = top; r <= bottom; r++) {
        if (tileAt(this.level, col, r) === SOLID) {
          body.x = col * TILE - w;
          body.vx = 0;
          return;
        }
      }
    } else if (dx < 0) {
      const col = Math.floor(body.x / TILE);
      for (let r = top; r <= bottom; r++) {
        if (tileAt(this.level, col, r) === SOLID) {
          body.x = (col + 1) * TILE;
          body.vx = 0;
          return;
        }
      }
    }
  }

  #moveY(
    body: { x: number; y: number; vy: number; onGround: boolean },
    w: number,
    h: number,
    dy: number,
  ) {
    const prevBottom = body.y + h;
    body.y += dy;
    const left = Math.floor(body.x / TILE);
    const right = Math.floor((body.x + w - 0.01) / TILE);
    if (dy > 0) {
      const row = Math.floor((body.y + h) / TILE);
      for (let c = left; c <= right; c++) {
        const tile = tileAt(this.level, c, row);
        const lands = tile === SOLID || (tile === ONE_WAY && prevBottom <= row * TILE + 0.5);
        if (lands) {
          body.y = row * TILE - h;
          body.vy = 0;
          body.onGround = true;
          return;
        }
      }
    } else if (dy < 0) {
      const row = Math.floor(body.y / TILE);
      for (let c = left; c <= right; c++) {
        if (tileAt(this.level, c, row) === SOLID) {
          body.y = (row + 1) * TILE;
          body.vy = 0;
          return;
        }
      }
    }
  }
}

export { ENEMY_H, ENEMY_W, PLAYER_H, PLAYER_W };
