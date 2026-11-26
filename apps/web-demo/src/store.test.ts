import { createEmptyCard } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import { type KeyValueStorage, LocalStorageProgressStore, memoryStorage } from './store.ts';

describe('LocalStorageProgressStore', () => {
  it('starts empty and keeps XP, streak, cards and answers across page loads', () => {
    const storage = memoryStorage();
    const first = new LocalStorageProgressStore('pack-a', storage);
    expect(first.xp).toBe(0);
    expect(first.getCard('q1')).toBeUndefined();

    const at = new Date('2026-11-26T10:00:00Z');
    first.addXp(10);
    first.setStreak(2);
    first.setCard('q1', createEmptyCard(at));
    first.recordAnswer('q1', true, at);
    first.recordAnswer('q2', false, at);

    const again = new LocalStorageProgressStore('pack-a', storage);
    expect(again.xp).toBe(10);
    expect(again.streak).toBe(2);
    expect(again.getCard('q1')).toMatchObject({ reps: 0 });
    expect(again.answeredOn(at)).toBe(2);
    expect(again.totals()).toEqual({ right: 1, asked: 2 });
    expect(again.seen).toBe(1);
  });

  it('keeps each pack separate', () => {
    const storage = memoryStorage();
    new LocalStorageProgressStore('pack-a', storage).addXp(5);
    expect(new LocalStorageProgressStore('pack-b', storage).xp).toBe(0);
  });

  it('starts fresh from unreadable data instead of breaking the page', () => {
    const storage = memoryStorage();
    storage.setItem('game-learning:progress:pack-a', '{not json');
    expect(new LocalStorageProgressStore('pack-a', storage).xp).toBe(0);
    storage.setItem('game-learning:progress:pack-a', JSON.stringify({ version: 9, xp: 3 }));
    expect(new LocalStorageProgressStore('pack-a', storage).xp).toBe(0);
  });

  it('keeps working in memory when the browser refuses to store', () => {
    const blocked: KeyValueStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    const store = new LocalStorageProgressStore('pack-a', blocked);
    store.addXp(10);
    expect(store.xp).toBe(10);
  });

  it('forgets a pack on reset', () => {
    const storage = memoryStorage();
    const store = new LocalStorageProgressStore('pack-a', storage);
    store.addXp(10);
    store.reset();
    expect(store.xp).toBe(0);
    expect(new LocalStorageProgressStore('pack-a', storage).xp).toBe(0);
  });
});
