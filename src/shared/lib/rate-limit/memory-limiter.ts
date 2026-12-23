import { stateBeforeNextCall, stateOfCountedCall } from "./limit-state";
import type { RateLimiter } from "./types";

const DEFAULT_MAX_ENTRIES = 10_000;

type Entry = { count: number; resetAt: number };

type Options = { now?: () => number; maxEntries?: number };

// WHY: performance.now() cannot be set back like the clock of the server, so a block always
// ends on time.
export function createMemoryLimiter({
  now = () => performance.now(),
  maxEntries = DEFAULT_MAX_ENTRIES,
}: Options = {}): RateLimiter & { size(): number } {
  // WHY: a key is deleted before its window starts again, so the insertion order of the map
  // is the order of window starts and the first key is the oldest.
  const entries = new Map<string, Entry>();

  function liveEntry(key: string, current: number): Entry | undefined {
    const entry = entries.get(key);
    return entry !== undefined && entry.resetAt > current ? entry : undefined;
  }

  function makeRoom(current: number): void {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= current) {
        entries.delete(key);
      }
    }
    if (entries.size >= maxEntries) {
      entries.delete(entries.keys().next().value as string);
    }
  }

  function startWindow(key: string, current: number, windowMs: number): Entry {
    entries.delete(key);
    if (entries.size >= maxEntries) {
      makeRoom(current);
    }
    const entry = { count: 0, resetAt: current + windowMs };
    entries.set(key, entry);
    return entry;
  }

  return {
    async consume(key, { windowSeconds, max }) {
      const current = now();
      const entry =
        liveEntry(key, current) ??
        startWindow(key, current, windowSeconds * 1000);
      entry.count += 1;
      return stateOfCountedCall({
        count: entry.count,
        max,
        resetMs: entry.resetAt - current,
      });
    },
    async peek(key, { windowSeconds, max }) {
      const current = now();
      const { count, resetAt } = liveEntry(key, current) ?? {
        count: 0,
        resetAt: current + windowSeconds * 1000,
      };
      return stateBeforeNextCall({ count, max, resetMs: resetAt - current });
    },
    size: () => entries.size,
  };
}
