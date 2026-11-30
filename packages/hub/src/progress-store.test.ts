import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileProgressStore } from './progress-store.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function file() {
  const dir = mkdtempSync(join(tmpdir(), 'gl-progress-'));
  dirs.push(dir);
  return join(dir, 'pack.json');
}

describe('FileProgressStore: practise this area', () => {
  it('the facts still waiting are written to the file and read back after a restart', () => {
    const path = file();
    const store = new FileProgressStore(path);
    expect(store.practice).toEqual([]);
    store.setPractice(['f1', 'f2']);
    store.flush();
    expect(new FileProgressStore(path).practice).toEqual(['f1', 'f2']);
  });

  it('an empty list removes the entry from the file', () => {
    const path = file();
    const store = new FileProgressStore(path);
    store.setPractice(['f1']);
    store.setPractice([]);
    store.flush();
    expect(JSON.parse(readFileSync(path, 'utf8'))).not.toHaveProperty('practice');
    expect(new FileProgressStore(path).practice).toEqual([]);
  });
});
