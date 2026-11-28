import { DurableObject } from 'cloudflare:workers';
import type { Env } from './index.ts';
import { allowInWindow, LIMITS } from './limits.ts';

/**
 * Counts room creations for one IP address (one object per IP, named by the address). Keeps only
 * the creation times of the last hour and deletes itself when they run out.
 */
export class CreateLimiter extends DurableObject<Env> {
  async allow(max: number, now = Date.now()): Promise<{ allowed: boolean; retryAfterMs: number }> {
    const times = (await this.ctx.storage.get<number[]>('times')) ?? [];
    const result = allowInWindow(times, now, LIMITS.createWindowMs, max);
    await this.ctx.storage.put('times', result.times);
    const last = result.times[result.times.length - 1] ?? now;
    await this.ctx.storage.setAlarm(last + LIMITS.createWindowMs);
    return { allowed: result.allowed, retryAfterMs: result.retryAfterMs };
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
