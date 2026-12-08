export type RateLimitOptions = { window: number; max: number };

export type RateLimitResult =
  { allowed: true; retryAfter: null } | { allowed: false; retryAfter: number };

export type RateLimitStorage = {
  consume(key: string, options: RateLimitOptions): Promise<RateLimitResult>;
};

type Entry = { count: number; resetAt: number };

export function createMemoryRateLimitStorage(
  now: () => number = Date.now,
): RateLimitStorage {
  const entries = new Map<string, Entry>();

  return {
    async consume(key, { window, max }) {
      const current = now();
      const existing = entries.get(key);
      const entry =
        existing !== undefined && existing.resetAt > current
          ? existing
          : { count: 0, resetAt: current + window * 1000 };
      entries.set(key, entry);

      if (entry.count >= max) {
        return {
          allowed: false,
          retryAfter: Math.ceil((entry.resetAt - current) / 1000),
        };
      }
      entry.count += 1;
      return { allowed: true, retryAfter: null };
    },
  };
}
