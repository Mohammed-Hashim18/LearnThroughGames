/**
 * Knowledge map: the pack drawn like a game map. Each lesson is an area, each fact a room.
 * Rooms are joined by corridors, areas by gates. Pure and IO-free: the same pack gives the same
 * map every time (the "random" shapes come from a seed made of the ids), and the screen only
 * draws what this returns.
 */
import { type AnswerStats, type FactStatus, factStatus, type ReportInput } from './report.ts';

/**
 * - `fog`: never asked (hidden, dark)
 * - `weak`: seen, but often wrong or forgotten (a dim outline)
 * - `learning`: mostly right, not long-term yet (partly filled)
 * - `mastered`: in long-term review and right (full colour, a bench)
 */
export type RoomState = 'fog' | 'weak' | 'learning' | 'mastered';

const STATE: Record<FactStatus, RoomState> = {
  'not-seen': 'fog',
  weak: 'weak',
  learning: 'learning',
  strong: 'mastered',
};

export interface MapRoom {
  /** The fact id. */
  id: string;
  areaId: string;
  statement: string;
  state: RoomState;
  /** How full the room is drawn, 0 (fog) to 1 (mastered). */
  fill: number;
  asked: number;
  right: number;
  wrong: number;
  /** ISO time of the last answer about this fact, if any. */
  lastSeen?: string;
  /** ISO time of the next planned review (the earliest of its questions), if any. */
  nextReview?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapArea {
  /** The lesson id. */
  id: string;
  title: string;
  unitTitle?: string;
  rooms: MapRoom[];
  mastered: number;
  /** Share of rooms mastered, 0–100. */
  percent: number;
  /** At least one room was seen (an area all in fog is drawn as unexplored). */
  explored: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapCorridor {
  from: string;
  to: string;
  /** A gate joins two areas; other corridors join rooms of one area. */
  gate: boolean;
  /** Corridor seen: one of its rooms is out of the fog. */
  open: boolean;
  /** A line with right-angle turns, from the centre of `from` to the centre of `to`. */
  points: [number, number][];
}

export interface KnowledgeMap {
  width: number;
  height: number;
  areas: MapArea[];
  corridors: MapCorridor[];
  totals: { rooms: number; mastered: number; percent: number };
}

export interface KnowledgeMapInput {
  lessons: ReportInput['lessons'];
  facts: ReportInput['facts'];
  questions: ReportInput['questions'];
  /** Spaced-repetition cards by question id, as saved (`due`, `last_review` are dates or ISO text). */
  cards: Record<
    string,
    | {
        state?: number | string;
        reps?: number;
        lapses?: number;
        due?: string | Date;
        last_review?: string | Date | null;
      }
    | undefined
  >;
  answers?: Record<string, AnswerStats | undefined>;
}

export interface KnowledgeMapOptions {
  /** Right-to-left: the first area starts on the right. */
  mirror?: boolean;
}

// Sizes in map units (the screen scales them).
const PITCH_X = 78;
const PITCH_Y = 62;
const PAD = 24;
const TITLE = 34;
const GAP = 48;

export function buildKnowledgeMap(
  input: KnowledgeMapInput,
  options: KnowledgeMapOptions = {},
): KnowledgeMap {
  const questionsByFact = new Map<string, string[]>();
  for (const q of input.questions) {
    for (const id of q.factIds) questionsByFact.set(id, [...(questionsByFact.get(id) ?? []), q.id]);
  }

  // 1. Areas with their rooms, each laid out from (0, 0).
  const local = input.lessons
    .map((lesson) => {
      const facts = input.facts.filter((f) => f.lessonId === lesson.id);
      const cols = Math.max(1, Math.ceil(Math.sqrt(facts.length * 1.6)));
      const rows = Math.max(1, Math.ceil(facts.length / cols));
      const rooms = facts.map((fact, i): MapRoom => {
        const ids = questionsByFact.get(fact.id) ?? [];
        const progress = factStatus(ids, input);
        const state = STATE[progress.status];
        const rand = seeded(fact.id);
        const row = Math.floor(i / cols);
        // Snake order: every other row runs back, so the path through the rooms is short.
        const col = row % 2 === 0 ? i % cols : cols - 1 - (i % cols);
        const w = Math.round(40 + rand() * 20);
        const h = Math.round(28 + rand() * 14);
        const x = PAD + col * PITCH_X + (PITCH_X - w) / 2 + Math.round((rand() - 0.5) * 10);
        const y = PAD + TITLE + row * PITCH_Y + (PITCH_Y - h) / 2 + Math.round((rand() - 0.5) * 8);
        return {
          id: fact.id,
          areaId: lesson.id,
          statement: fact.statement,
          state,
          fill: fillOf(state, progress.asked, progress.right),
          asked: progress.asked,
          right: progress.right,
          wrong: progress.asked - progress.right,
          ...dates(ids, input),
          x,
          y,
          w,
          h,
        };
      });
      const mastered = rooms.filter((r) => r.state === 'mastered').length;
      const area: MapArea = {
        id: lesson.id,
        title: lesson.title,
        ...(lesson.unitTitle ? { unitTitle: lesson.unitTitle } : {}),
        rooms,
        mastered,
        percent: rooms.length ? Math.round((100 * mastered) / rooms.length) : 0,
        explored: rooms.some((r) => r.state !== 'fog'),
        x: 0,
        y: 0,
        w: cols * PITCH_X + 2 * PAD,
        h: rows * PITCH_Y + 2 * PAD + TITLE,
      };
      return { area, cols };
    })
    .filter(({ area }) => area.rooms.length > 0);

  // 2. Areas on a grid, row by row, every other row running back (like the rooms).
  const perRow = Math.min(local.length, Math.max(1, Math.round(Math.sqrt(local.length * 1.5))));
  const rows: (typeof local)[] = [];
  for (let i = 0; i < local.length; i += perRow) rows.push(local.slice(i, i + perRow));
  let y = GAP / 2;
  let width = 0;
  for (const [r, row] of rows.entries()) {
    const rowHeight = Math.max(...row.map(({ area }) => area.h));
    const placed = r % 2 === 0 ? row : [...row].reverse();
    let x = GAP / 2;
    for (const { area } of placed) {
      const slack = rowHeight - area.h;
      const dy = slack > 0 ? Math.round(seeded(`${area.id}#y`)() * slack) : 0;
      move(area, x, y + dy);
      x += area.w + GAP;
    }
    width = Math.max(width, x - GAP / 2);
    y += rowHeight + GAP;
  }
  const height = local.length ? y - GAP / 2 : 0;
  const areas = local.map(({ area }) => area);

  // 3. Corridors: along each area's path, a few side loops, and a gate to the next area.
  const corridors: MapCorridor[] = [];
  for (const { area, cols } of local) {
    const { rooms } = area;
    for (let i = 1; i < rooms.length; i++) corridors.push(corridor(rooms[i - 1], rooms[i], false));
    // Side loops (seeded): a room joined to the one above it, when that is not already its path.
    for (let i = cols; i < rooms.length; i++) {
      const row = Math.floor(i / cols);
      const col = row % 2 === 0 ? i % cols : cols - 1 - (i % cols);
      const aboveIndex = (row - 1) * cols + (row % 2 === 0 ? cols - 1 - col : col);
      if (Math.abs(aboveIndex - i) === 1) continue;
      if (seeded(`${rooms[i]?.id}#loop`)() < 0.4) {
        corridors.push(corridor(rooms[aboveIndex], rooms[i], false));
      }
    }
  }
  for (let i = 1; i < areas.length; i++) {
    const before = areas[i - 1]?.rooms.at(-1);
    const after = areas[i]?.rooms[0];
    corridors.push(corridor(before, after, true));
  }

  const map: KnowledgeMap = {
    width,
    height,
    areas,
    corridors,
    totals: totals(areas),
  };
  return options.mirror ? mirrored(map) : map;
}

function fillOf(state: RoomState, asked: number, right: number): number {
  if (state === 'fog') return 0;
  if (state === 'mastered') return 1;
  if (state === 'weak') return 0.15;
  return Math.min(0.8, Math.max(0.35, asked ? (right / asked) * 0.8 : 0.35));
}

function dates(
  questionIds: string[],
  input: KnowledgeMapInput,
): { lastSeen?: string; nextReview?: string } {
  let lastSeen: string | undefined;
  let nextReview: string | undefined;
  for (const id of questionIds) {
    const card = input.cards[id];
    const answered = input.answers?.[id]?.lastAt || iso(card?.last_review);
    if (answered && (!lastSeen || answered > lastSeen)) lastSeen = answered;
    const due = card?.reps ? iso(card.due) : undefined;
    if (due && (!nextReview || due < nextReview)) nextReview = due;
  }
  return { ...(lastSeen ? { lastSeen } : {}), ...(nextReview ? { nextReview } : {}) };
}

function iso(value: string | Date | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function move(area: MapArea, x: number, y: number) {
  area.x = x;
  area.y = y;
  for (const room of area.rooms) {
    room.x += x;
    room.y += y;
  }
}

const centre = (r: MapRoom): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];

function corridor(a: MapRoom | undefined, b: MapRoom | undefined, gate: boolean): MapCorridor {
  if (!a || !b) throw new Error('corridor needs two rooms');
  const [ax, ay] = centre(a);
  const [bx, by] = centre(b);
  // Mostly sideways: turn halfway across; mostly up or down: turn halfway down.
  const points: [number, number][] =
    Math.abs(bx - ax) >= Math.abs(by - ay)
      ? [
          [ax, ay],
          [(ax + bx) / 2, ay],
          [(ax + bx) / 2, by],
          [bx, by],
        ]
      : [
          [ax, ay],
          [ax, (ay + by) / 2],
          [bx, (ay + by) / 2],
          [bx, by],
        ];
  return { from: a.id, to: b.id, gate, open: a.state !== 'fog' || b.state !== 'fog', points };
}

function totals(areas: MapArea[]): KnowledgeMap['totals'] {
  const rooms = areas.reduce((n, a) => n + a.rooms.length, 0);
  const mastered = areas.reduce((n, a) => n + a.mastered, 0);
  return { rooms, mastered, percent: rooms ? Math.round((100 * mastered) / rooms) : 0 };
}

function mirrored(map: KnowledgeMap): KnowledgeMap {
  const flip = <T extends { x: number; w: number }>(box: T): T => ({
    ...box,
    x: map.width - box.x - box.w,
  });
  return {
    ...map,
    areas: map.areas.map((a) => ({ ...flip(a), rooms: a.rooms.map(flip) })),
    corridors: map.corridors.map((c) => ({
      ...c,
      points: c.points.map(([x, y]): [number, number] => [map.width - x, y]),
    })),
  };
}

/** A small seeded random generator (mulberry32 on an FNV-1a hash of the text). */
export function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
