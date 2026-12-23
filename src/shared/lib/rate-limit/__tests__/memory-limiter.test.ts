import { afterEach, describe, expect, it, vi } from "vitest";
import { test, fc } from "@fast-check/vitest";
import { createMemoryLimiter } from "../memory-limiter";

const RULE = { windowSeconds: 60, max: 3 };

function clock(startMs = 0) {
  let now = startMs;
  return {
    now: () => now,
    set(ms: number) {
      now = ms;
    },
  };
}

async function useUp(
  limiter: ReturnType<typeof createMemoryLimiter>,
  key: string,
) {
  await limiter.consume(key, RULE);
  await limiter.consume(key, RULE);
  await limiter.consume(key, RULE);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createMemoryLimiter consume", () => {
  it("counts down the remaining quota, then refuses the 4th call", async () => {
    const limiter = createMemoryLimiter({ now: clock().now });

    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 0,
      resetSeconds: 60,
    });
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
  });

  it.each([
    [33_000, 27],
    [57_800, 3],
    [59_000, 1],
    [59_999, 1],
  ])(
    "at %i ms still refuses and reports %i seconds, rounded up",
    async (atMs, resetSeconds) => {
      const time = clock();
      const limiter = createMemoryLimiter({ now: time.now });
      await useUp(limiter, "a");

      time.set(atMs);

      expect(await limiter.consume("a", RULE)).toEqual({
        allowed: false,
        remaining: 0,
        resetSeconds,
      });
    },
  );

  it("starts a full new window at 60,000 ms", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now });
    await useUp(limiter, "a");

    time.set(60_000);

    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(await limiter.consume("a", RULE)).toMatchObject({ remaining: 1 });
    expect(await limiter.consume("a", RULE)).toMatchObject({ remaining: 0 });
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
  });

  it("does not extend the window when a refused call is made", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now });
    await useUp(limiter, "a");
    time.set(36_000);
    await limiter.consume("a", RULE);
    await limiter.consume("a", RULE);

    time.set(60_000);

    expect(await limiter.consume("a", RULE)).toMatchObject({ allowed: true });
  });

  it("counts another key on its own", async () => {
    const limiter = createMemoryLimiter({ now: clock().now });
    await useUp(limiter, "a");

    expect(await limiter.consume("b", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(await limiter.consume("a", RULE)).toMatchObject({ allowed: false });
  });

  it("allows one call per window when max is 1", async () => {
    const limiter = createMemoryLimiter({ now: clock().now });
    const rule = { windowSeconds: 10, max: 1 };

    expect(await limiter.consume("a", rule)).toEqual({
      allowed: true,
      remaining: 0,
      resetSeconds: 10,
    });
    expect(await limiter.consume("a", rule)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 10,
    });
  });

  it("measures real time when no clock is given", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-07T10:00:00.000Z") });
    const limiter = createMemoryLimiter();
    await useUp(limiter, "a");

    vi.advanceTimersByTime(59_999);
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 1,
    });
    vi.advanceTimersByTime(1);
    expect(await limiter.consume("a", RULE)).toMatchObject({ allowed: true });
  });

  it("ends a block after 60 seconds when the system clock goes back one hour", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-07T10:00:00.000Z") });
    const limiter = createMemoryLimiter();
    await useUp(limiter, "a");

    vi.setSystemTime(new Date("2026-12-07T09:00:00.000Z"));
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
    vi.advanceTimersByTime(60_000);
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
  });
});

describe("createMemoryLimiter peek", () => {
  it("reports the full quota of an unknown key, twice the same, and stores nothing", async () => {
    const limiter = createMemoryLimiter({ now: clock().now });

    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 3,
      resetSeconds: 60,
    });
    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 3,
      resetSeconds: 60,
    });
    expect(limiter.size()).toBe(0);
  });

  it("takes nothing from the quota of a counted key", async () => {
    const limiter = createMemoryLimiter({ now: clock().now });
    await limiter.consume("a", RULE);
    await limiter.consume("a", RULE);

    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 0,
      resetSeconds: 60,
    });
  });

  it("says no once the quota is used up, before any call was refused", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now });
    await useUp(limiter, "a");

    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
    time.set(33_000);
    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 27,
    });
  });

  it("reports the full quota again at 60,000 ms and not at 59,999 ms", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now });
    await useUp(limiter, "a");

    time.set(59_999);
    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 1,
    });
    time.set(60_000);
    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 3,
      resetSeconds: 60,
    });
  });
});

describe("createMemoryLimiter size cap", () => {
  it("drops the oldest key when a third one comes to a store for two", async () => {
    const limiter = createMemoryLimiter({ now: clock().now, maxEntries: 2 });
    await limiter.consume("a", RULE);
    await limiter.consume("b", RULE);
    await limiter.consume("c", RULE);

    expect(limiter.size()).toBe(2);
    expect(await limiter.peek("b", RULE)).toMatchObject({ remaining: 2 });
    expect(await limiter.peek("c", RULE)).toMatchObject({ remaining: 2 });
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
  });

  it("removes every expired key before it drops a live one", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now, maxEntries: 2 });
    await limiter.consume("a", RULE);
    await limiter.consume("b", RULE);

    time.set(60_000);
    await limiter.consume("c", RULE);

    expect(limiter.size()).toBe(1);
  });

  it("keeps an older live key when a newer one has expired", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now, maxEntries: 2 });
    await limiter.consume("live", RULE);
    await limiter.consume("short", { windowSeconds: 1, max: 3 });

    time.set(1_000);
    await limiter.consume("c", RULE);

    expect(limiter.size()).toBe(2);
    expect(await limiter.peek("live", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 59,
    });
  });

  it("leaves expired keys alone until the store is full", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now, maxEntries: 3 });
    await limiter.consume("a", RULE);
    await limiter.consume("b", RULE);

    time.set(60_000);
    await limiter.consume("c", RULE);
    expect(limiter.size()).toBe(3);

    await limiter.consume("d", RULE);
    expect(limiter.size()).toBe(2);
  });

  it("drops nothing when a full store counts a key it already holds", async () => {
    const limiter = createMemoryLimiter({ now: clock().now, maxEntries: 2 });
    await limiter.consume("a", RULE);
    await limiter.consume("b", RULE);

    expect(await limiter.consume("b", RULE)).toMatchObject({ remaining: 1 });

    expect(limiter.size()).toBe(2);
    expect(await limiter.peek("a", RULE)).toMatchObject({ remaining: 2 });
  });

  it("drops no live key when an expired key starts again in a full store", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now, maxEntries: 2 });
    await limiter.consume("a", RULE);
    time.set(30_000);
    await limiter.consume("b", RULE);

    time.set(60_000);
    await limiter.consume("a", RULE);

    expect(limiter.size()).toBe(2);
    expect(await limiter.peek("b", RULE)).toMatchObject({ remaining: 2 });
  });

  it("treats a key whose window started again as newer than the others", async () => {
    const time = clock();
    const limiter = createMemoryLimiter({ now: time.now, maxEntries: 3 });
    await limiter.consume("a", RULE);
    time.set(30_000);
    await limiter.consume("b", RULE);
    time.set(60_000);
    await limiter.consume("a", RULE);
    await limiter.consume("c", RULE);

    await limiter.consume("d", RULE);

    expect(await limiter.peek("a", RULE)).toMatchObject({ remaining: 2 });
    expect(await limiter.peek("b", RULE)).toMatchObject({ remaining: 3 });
  });

  it("holds 10,000 keys by default", async () => {
    const limiter = createMemoryLimiter({ now: clock().now });
    for (let address = 1; address <= 10_000; address += 1) {
      await limiter.consume(`address-${address}`, RULE);
    }
    expect(limiter.size()).toBe(10_000);
    expect(await limiter.peek("address-1", RULE)).toMatchObject({
      remaining: 2,
    });

    await limiter.consume("address-10001", RULE);

    expect(limiter.size()).toBe(10_000);
    expect(await limiter.peek("address-1", RULE)).toMatchObject({
      remaining: 3,
    });
  });
});

describe("createMemoryLimiter invariants", () => {
  test.prop(
    [
      fc.integer({ min: 1, max: 20 }),
      fc.integer({ min: 1, max: 3600 }),
      fc.integer({ min: 1, max: 20 }),
    ],
    { numRuns: 50 },
  )(
    "allows exactly max calls in one window",
    async (max, windowSeconds, extra) => {
      const limiter = createMemoryLimiter({ now: clock().now });
      const results = [];
      for (let call = 0; call < max + extra; call += 1) {
        results.push(await limiter.consume("a", { windowSeconds, max }));
      }

      expect(results.filter((result) => result.allowed)).toHaveLength(max);
      expect(results.slice(max).some((result) => result.allowed)).toBe(false);
      expect(results[max - 1]?.remaining).toBe(0);
    },
  );

  test.prop(
    [
      fc.array(
        fc.record({
          key: fc.constantFrom("a", "b", "c", "d", "e"),
          waitMs: fc.integer({ min: 0, max: 7_000 }),
        }),
        { maxLength: 60 },
      ),
    ],
    { numRuns: 100 },
  )(
    "peek foretells consume, results stay in range and the store stays in its cap",
    async (calls) => {
      const time = clock();
      const limiter = createMemoryLimiter({ now: time.now, maxEntries: 3 });
      const rule = { windowSeconds: 10, max: 2 };
      let elapsed = 0;
      for (const { key, waitMs } of calls) {
        elapsed += waitMs;
        time.set(elapsed);
        const foretold = await limiter.peek(key, rule);
        const result = await limiter.consume(key, rule);

        expect(result.allowed).toBe(foretold.allowed);
        expect(result.resetSeconds).toBe(foretold.resetSeconds);
        expect([0, 1]).toContain(result.remaining);
        expect(Number.isInteger(result.resetSeconds)).toBe(true);
        expect(result.resetSeconds).toBeGreaterThanOrEqual(1);
        expect(result.resetSeconds).toBeLessThanOrEqual(10);
        expect(limiter.size()).toBeLessThanOrEqual(3);
      }
    },
  );
});
