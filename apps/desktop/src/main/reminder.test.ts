import { describe, expect, it } from 'vitest';
import { reminderDue } from './reminder.ts';

describe('reminderDue', () => {
  const at = (h: number, m: number) => new Date(2026, 10, 28, h, m);

  it('is due once the time has passed, once a day', () => {
    expect(reminderDue('18:30', at(18, 29), undefined)).toBe(false);
    expect(reminderDue('18:30', at(18, 30), undefined)).toBe(true);
    expect(reminderDue('18:30', at(23, 0), '2026-11-27')).toBe(true);
    expect(reminderDue('18:30', at(23, 0), '2026-11-28')).toBe(false);
  });

  it('is off when empty or not a time', () => {
    expect(reminderDue('', at(23, 0), undefined)).toBe(false);
    expect(reminderDue('25:00', at(23, 0), undefined)).toBe(false);
    expect(reminderDue('soon', at(23, 0), undefined)).toBe(false);
  });
});
