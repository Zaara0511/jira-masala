import "server-only";

/**
 * A small in-memory sliding-window rate limiter.
 *
 * Limits of this approach (fine for now, see the auto-fill endpoint):
 *  - Counts live in this server process only. A restart clears them, and if
 *    the app runs on more than one instance each instance counts on its own,
 *    so the real limit is `limit × instances`.
 *  - It is meant to stop accidental loops and keep AI costs predictable, not
 *    to resist a determined attacker. Use a shared store (Redis, the
 *    database) if that is ever needed.
 *
 * Memory: timestamps older than the window are dropped on every check, and
 * the whole map is swept at most once per window (and whenever it grows past
 * `maxKeys`), so entries for users who stopped calling do not accumulate.
 */
export function createRateLimiter(options: { windowMs: number; maxKeys?: number }) {
  const { windowMs, maxKeys = 5000 } = options;
  const hits = new Map<string, number[]>();
  let lastSweep = 0;

  const sweep = (now: number) => {
    for (const [key, times] of hits) {
      const fresh = times.filter((t) => now - t < windowMs);
      if (fresh.length) hits.set(key, fresh);
      else hits.delete(key);
    }
    lastSweep = now;
  };

  return {
    /** Record one request for `key`. `ok: false` when it is over `limit`. */
    take(key: string, limit: number, now = Date.now()): { ok: true } | { ok: false; retryAfterMs: number } {
      if (now - lastSweep >= windowMs || hits.size > maxKeys) sweep(now);
      const times = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (times.length >= limit) {
        hits.set(key, times);
        return { ok: false, retryAfterMs: Math.max(1, windowMs - (now - times[0])) };
      }
      times.push(now);
      hits.set(key, times);
      return { ok: true };
    },
    /** Number of keys held (for tests). */
    size: () => hits.size,
    reset: () => {
      hits.clear();
      lastSweep = 0;
    },
  };
}
