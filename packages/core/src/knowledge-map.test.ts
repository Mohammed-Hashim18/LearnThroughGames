import { describe, expect, it } from 'vitest';
import { buildKnowledgeMap, type KnowledgeMapInput, type MapRoom } from './knowledge-map.ts';

const lessons = [
  { id: 'l1', title: 'The Sun', unitTitle: 'Space' },
  { id: 'l2', title: 'Planets', unitTitle: 'Space' },
  { id: 'l3', title: 'Empty lesson' },
];
const facts = [
  ...Array.from({ length: 7 }, (_, i) => ({
    id: `l1-f${i + 1}`,
    lessonId: 'l1',
    statement: `Sun fact ${i + 1}`,
  })),
  ...Array.from({ length: 4 }, (_, i) => ({
    id: `l2-f${i + 1}`,
    lessonId: 'l2',
    statement: `Planet fact ${i + 1}`,
  })),
];
const questions = facts.map((f) => ({ id: `q-${f.id}`, factIds: [f.id] }));

const input = (extra: Partial<KnowledgeMapInput> = {}): KnowledgeMapInput => ({
  lessons,
  facts,
  questions,
  cards: {},
  ...extra,
});

const answer = (
  asked: number,
  right: number,
  lastCorrect = true,
  lastAt = '2026-11-20T10:00:00.000Z',
) => ({
  asked,
  right,
  lastCorrect,
  lastAt,
});

const overlaps = (a: MapRoom, b: MapRoom) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('buildKnowledgeMap', () => {
  it('makes an area per lesson with facts and a room per fact, all in fog at first', () => {
    const map = buildKnowledgeMap(input());
    expect(map.areas.map((a) => a.id)).toEqual(['l1', 'l2']);
    expect(map.areas[0]?.rooms).toHaveLength(7);
    expect(map.areas.every((a) => !a.explored && a.percent === 0)).toBe(true);
    expect(map.areas.flatMap((a) => a.rooms).every((r) => r.state === 'fog' && r.fill === 0)).toBe(
      true,
    );
    expect(map.totals).toEqual({ rooms: 11, mastered: 0, percent: 0 });
  });

  it('gives each room its state from the answers and the review cards', () => {
    const map = buildKnowledgeMap(
      input({
        cards: {
          'q-l1-f1': { state: 2, reps: 5, due: '2026-12-10T00:00:00.000Z' },
          'q-l1-f2': { state: 2, reps: 2, due: '2026-11-30T00:00:00.000Z' },
          'q-l1-f3': { state: 3, reps: 3, lapses: 1, due: '2026-11-21T00:00:00.000Z' },
        },
        answers: {
          'q-l1-f1': answer(5, 5),
          'q-l1-f2': answer(3, 2),
          'q-l1-f3': answer(3, 1, false),
        },
      }),
    );
    const rooms = map.areas[0]?.rooms ?? [];
    const byId = (id: string) => rooms.find((r) => r.id === id);
    expect(byId('l1-f1')).toMatchObject({
      state: 'mastered',
      fill: 1,
      asked: 5,
      right: 5,
      wrong: 0,
      lastSeen: '2026-11-20T10:00:00.000Z',
      nextReview: '2026-12-10T00:00:00.000Z',
    });
    expect(byId('l1-f2')?.state).toBe('learning'); // 67% right: not mastered yet
    expect(byId('l1-f2')?.fill).toBeGreaterThan(0.3);
    expect(byId('l1-f2')?.fill).toBeLessThan(1);
    expect(byId('l1-f3')).toMatchObject({ state: 'weak', wrong: 2 });
    expect(byId('l1-f4')?.lastSeen).toBeUndefined();
    expect(map.areas[0]).toMatchObject({ mastered: 1, percent: 14, explored: true });
    expect(map.totals).toEqual({ rooms: 11, mastered: 1, percent: 9 });
  });

  it('uses the card when an older progress file has no answer counts', () => {
    const map = buildKnowledgeMap(
      input({ cards: { 'q-l2-f1': { state: 2, reps: 4, last_review: '2026-11-01T08:00:00Z' } } }),
    );
    expect(map.areas[1]?.rooms[0]).toMatchObject({
      state: 'mastered',
      lastSeen: '2026-11-01T08:00:00.000Z',
    });
  });

  it('is the same map every time (deterministic layout)', () => {
    expect(buildKnowledgeMap(input())).toEqual(buildKnowledgeMap(input()));
  });

  it('keeps rooms inside their area, apart from each other, and areas apart', () => {
    const map = buildKnowledgeMap(input());
    for (const area of map.areas) {
      for (const room of area.rooms) {
        expect(room.x).toBeGreaterThanOrEqual(area.x);
        expect(room.y).toBeGreaterThanOrEqual(area.y);
        expect(room.x + room.w).toBeLessThanOrEqual(area.x + area.w);
        expect(room.y + room.h).toBeLessThanOrEqual(area.y + area.h);
      }
      for (const [i, a] of area.rooms.entries()) {
        for (const b of area.rooms.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
      }
      expect(area.x + area.w).toBeLessThanOrEqual(map.width);
      expect(area.y + area.h).toBeLessThanOrEqual(map.height);
    }
    const [a, b] = map.areas;
    if (!a || !b) throw new Error('two areas');
    expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  });

  it('joins every room: a path through each area and a gate between areas', () => {
    const map = buildKnowledgeMap(input());
    const ids = map.areas.flatMap((a) => a.rooms.map((r) => r.id));
    // Every room is reachable from the first one.
    const reached = new Set([ids[0]]);
    for (let changed = true; changed; ) {
      changed = false;
      for (const c of map.corridors) {
        if (reached.has(c.from) !== reached.has(c.to)) {
          reached.add(c.from);
          reached.add(c.to);
          changed = true;
        }
      }
    }
    expect(reached.size).toBe(ids.length);
    const gates = map.corridors.filter((c) => c.gate);
    expect(gates).toEqual([expect.objectContaining({ from: 'l1-f7', to: 'l2-f1' })]);
    // Right-angle turns only.
    for (const c of map.corridors) {
      for (let i = 1; i < c.points.length; i++) {
        const [x1, y1] = c.points[i - 1] ?? [0, 0];
        const [x2, y2] = c.points[i] ?? [0, 0];
        expect(x1 === x2 || y1 === y2).toBe(true);
      }
    }
  });

  it('a corridor is open once one of its rooms was seen', () => {
    const map = buildKnowledgeMap(input({ answers: { 'q-l1-f1': answer(1, 1) } }));
    const open = map.corridors.filter((c) => c.open);
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((c) => c.from === 'l1-f1' || c.to === 'l1-f1')).toBe(true);
  });

  it('mirrors for right-to-left: the first area starts on the right', () => {
    const ltr = buildKnowledgeMap(input());
    const rtl = buildKnowledgeMap(input(), { mirror: true });
    const first = ltr.areas[0];
    const firstRtl = rtl.areas[0];
    if (!first || !firstRtl) throw new Error('areas');
    expect(firstRtl.x).toBe(ltr.width - first.x - first.w);
    expect(firstRtl.y).toBe(first.y);
    expect(firstRtl.x).toBeGreaterThan(rtl.width / 2 - firstRtl.w);
    expect(rtl.corridors[0]?.points[0]?.[0]).toBe(
      ltr.width - (ltr.corridors[0]?.points[0]?.[0] ?? 0),
    );
  });

  it('handles a pack with no facts', () => {
    expect(buildKnowledgeMap({ lessons, facts: [], questions: [], cards: {} })).toMatchObject({
      width: 0,
      height: 0,
      areas: [],
      corridors: [],
      totals: { rooms: 0, mastered: 0, percent: 0 },
    });
  });
});
