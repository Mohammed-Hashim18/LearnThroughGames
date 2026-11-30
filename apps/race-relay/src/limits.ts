/** Limits of the relay. The room rules (players, names) are enforced by the shared room module too. */
export const LIMITS = {
  /** Biggest message a player may send, in bytes (race/1 messages are well under 1 KB). */
  maxMessageBytes: 4096,
  /** Biggest POST /rooms body. */
  maxCreateBodyBytes: 4096,
  /** Open sockets per room: 4 players plus room for a few rejoins whose old socket is still open. */
  maxSockets: 8,
  /** Per connection: a burst of this many messages… */
  burst: 20,
  /** …refilled at this many messages a second. */
  perSecond: 5,
  /** Rate-limited messages in a row before the relay closes the connection. */
  strikesBeforeClose: 20,
  /** A room closes this long after it was created. */
  roomLifetimeMs: 2 * 60 * 60 * 1000,
  /** …or when nobody has been connected for this long. */
  emptyCloseMs: 10 * 60 * 1000,
  /** …or this long after the race ended (time to see the standings or start again). */
  endedCloseMs: 10 * 60 * 1000,
  /** Window of the per-IP room creation limit. */
  createWindowMs: 60 * 60 * 1000,
  /** Default rooms one IP may create per window (env ROOMS_PER_IP_PER_HOUR). */
  roomsPerIpPerHour: 10,
} as const;

/** A token bucket: `take()` is false when the connection sends too fast. */
export class TokenBucket {
  private tokens: number;
  private at: number;

  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
    now: number,
  ) {
    this.tokens = burst;
    this.at = now;
  }

  take(now: number): boolean {
    const elapsed = Math.max(0, now - this.at) / 1000;
    this.tokens = Math.min(this.burst, this.tokens + elapsed * this.perSecond);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** Sliding window of timestamps (the per-IP creation counter keeps one of these in storage). */
export function allowInWindow(
  times: number[],
  now: number,
  windowMs: number,
  max: number,
): { allowed: boolean; times: number[]; retryAfterMs: number } {
  const recent = times.filter((t) => t > now - windowMs);
  if (recent.length >= max) {
    const oldest = recent[0] ?? now;
    return { allowed: false, times: recent, retryAfterMs: Math.max(0, oldest + windowMs - now) };
  }
  recent.push(now);
  return { allowed: true, times: recent, retryAfterMs: 0 };
}
