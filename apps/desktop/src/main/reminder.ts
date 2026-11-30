import { dayKey } from '@game-learning/core';

/**
 * The daily reminder (setting dailyReminder, "HH:MM"): due once the time has passed today and
 * no reminder was shown today (`shownOn`, a day key). Local time, so it follows the PC's clock.
 */
export function reminderDue(time: string, now: Date, shownOn: string | undefined): boolean {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return false;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return shownOn !== dayKey(now) && now.getHours() * 60 + now.getMinutes() >= minutes;
}
