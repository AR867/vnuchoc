/**
 * Small fixed-window rate limiter with periodic cleanup.
 * In-memory: limits are per server instance (documented residual risk until a shared store exists).
 */
export class RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(cleanupEveryMs = 5 * 60 * 1000) {
    this.timer = setInterval(() => this.cleanup(), cleanupEveryMs);
    // Do not keep the process alive just for cleanup.
    if (this.timer && typeof (this.timer as any).unref === 'function') (this.timer as any).unref();
  }

  /** Registers one hit. Returns true while the key is within its limit. */
  hit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
    const entry = this.buckets.get(key);
    if (!entry || now > entry.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return max >= 1;
    }
    entry.count += 1;
    return entry.count <= max;
  }

  /** Checks without registering a hit. */
  isBlocked(key: string, max: number, now = Date.now()): boolean {
    const entry = this.buckets.get(key);
    return Boolean(entry && now <= entry.resetAt && entry.count >= max);
  }

  reset(key: string) {
    this.buckets.delete(key);
  }

  cleanup(now = Date.now()) {
    for (const [k, v] of this.buckets) {
      if (now > v.resetAt) this.buckets.delete(k);
    }
  }
}
