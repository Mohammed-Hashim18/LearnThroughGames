import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanUnfinished, isInside, listMyPacks, packId } from './my-packs.ts';

function makePackDir(root: string, name: string, title: string, questions: number, age: number) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'pack.json'),
    JSON.stringify({
      id: name,
      title,
      language: 'en',
      units: [{ lessons: [{}, {}] }],
    }),
  );
  writeFileSync(join(dir, 'questions.json'), JSON.stringify(Array.from({ length: questions })));
  const time = new Date(Date.now() - age * 60_000);
  utimesSync(join(dir, 'pack.json'), time, time);
  return dir;
}

describe('listMyPacks', () => {
  it('lists finished packs, newest first, and skips broken and half-made ones', () => {
    const root = mkdtempSync(join(tmpdir(), 'gl-packs-'));
    makePackDir(root, 'old', 'Old pack', 5, 60);
    makePackDir(root, 'new', 'New pack', 12, 1);
    makePackDir(root, '.making-x', 'Half', 1, 0);
    mkdirSync(join(root, 'broken'));
    writeFileSync(join(root, 'broken', 'pack.json'), '{ not json');
    const packs = listMyPacks(root);
    expect(packs.map((p) => p.title)).toEqual(['New pack', 'Old pack']);
    expect(packs[0]).toMatchObject({ id: 'new', lessons: 2, questions: 12, language: 'en' });
  });

  it('is empty when there is no packs folder yet', () => {
    expect(listMyPacks(join(tmpdir(), 'gl-no-such-folder-xyz'))).toEqual([]);
  });

  it('removes half-made packs', () => {
    const root = mkdtempSync(join(tmpdir(), 'gl-packs-'));
    const half = makePackDir(root, '.making-x', 'Half', 1, 0);
    const done = makePackDir(root, 'done', 'Done', 1, 0);
    cleanUnfinished(root);
    expect(existsSync(half)).toBe(false);
    expect(existsSync(done)).toBe(true);
  });
});

describe('isInside', () => {
  it('accepts only folders inside the packs folder', () => {
    const root = join(tmpdir(), 'packs');
    expect(isInside(root, join(root, 'a'))).toBe(true);
    expect(isInside(root, root)).toBe(false);
    expect(isInside(root, join(root, '..', 'other'))).toBe(false);
    expect(isInside(root, join(tmpdir(), 'packs-evil', 'a'))).toBe(false);
  });
});

describe('packId', () => {
  const now = new Date(2026, 10, 26, 20, 54, 7);
  it('makes a valid pack id from the title and time', () => {
    expect(packId('The Water Cycle!', now)).toBe('the-water-cycle-20261126-205407');
    expect(packId('دورة الماء', now)).toBe('pack-20261126-205407');
    expect(packId('', now)).toMatch(/^[a-z0-9][a-z0-9-]*$/);
  });
});
