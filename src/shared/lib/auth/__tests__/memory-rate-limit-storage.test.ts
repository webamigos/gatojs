import { afterEach, describe, expect, it, vi } from "vitest";
import { test, fc } from "@fast-check/vitest";
import { createMemoryRateLimitStorage } from "../memory-rate-limit-storage";

const KEY = "203.0.113.7/sign-in/email";
const ALLOWED = { allowed: true, retryAfter: null };

function clock(startMs = 1_000_000) {
  let now = startMs;
  return {
    now: () => now,
    advance(ms: number) {
      now += ms;
    },
  };
}

describe("createMemoryRateLimitStorage", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows 3 calls then blocks the 4th with the full window as retryAfter", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);
    const options = { window: 10, max: 3 };

    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
    expect(await store.consume(KEY, options)).toEqual({
      allowed: false,
      retryAfter: 10,
    });
  });

  it("allows again once the window of 10 seconds has elapsed", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);
    const options = { window: 10, max: 3 };
    for (let i = 0; i < 4; i += 1) {
      await store.consume(KEY, options);
    }

    time.advance(10_000);

    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
  });

  it("still blocks 1 ms before the window ends and reports retryAfter 1", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);
    const options = { window: 10, max: 3 };
    for (let i = 0; i < 3; i += 1) {
      await store.consume(KEY, options);
    }

    time.advance(9_999);

    expect(await store.consume(KEY, options)).toEqual({
      allowed: false,
      retryAfter: 1,
    });
  });

  it("reports the remaining seconds rounded up while blocked", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);
    const options = { window: 10, max: 3 };
    for (let i = 0; i < 3; i += 1) {
      await store.consume(KEY, options);
    }

    time.advance(7_800);

    expect(await store.consume(KEY, options)).toEqual({
      allowed: false,
      retryAfter: 3,
    });
  });

  it("does not extend the window when a blocked call is made", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);
    const options = { window: 10, max: 3 };
    for (let i = 0; i < 3; i += 1) {
      await store.consume(KEY, options);
    }
    time.advance(6_000);
    await store.consume(KEY, options);
    await store.consume(KEY, options);
    time.advance(4_000);

    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
  });

  it("starts a fresh window of count 1 after the reset", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);
    const options = { window: 10, max: 3 };
    for (let i = 0; i < 3; i += 1) {
      await store.consume(KEY, options);
    }
    time.advance(10_000);

    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
    expect(await store.consume(KEY, options)).toEqual({
      allowed: false,
      retryAfter: 10,
    });
  });

  it("counts different keys independently", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);
    const options = { window: 10, max: 3 };
    for (let i = 0; i < 3; i += 1) {
      await store.consume("203.0.113.7/sign-in/email", options);
    }

    expect(await store.consume("203.0.113.8/sign-in/email", options)).toEqual(
      ALLOWED,
    );
    expect(await store.consume("203.0.113.7/sign-in/email", options)).toEqual({
      allowed: false,
      retryAfter: 10,
    });
  });

  it("allows only one call per window when max is 1", async () => {
    const time = clock();
    const store = createMemoryRateLimitStorage(time.now);

    expect(await store.consume(KEY, { window: 60, max: 1 })).toEqual(ALLOWED);
    expect(await store.consume(KEY, { window: 60, max: 1 })).toEqual({
      allowed: false,
      retryAfter: 60,
    });
  });

  it("uses the system clock when none is given", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"));
    const store = createMemoryRateLimitStorage();
    const options = { window: 10, max: 1 };
    await store.consume(KEY, options);

    expect(await store.consume(KEY, options)).toEqual({
      allowed: false,
      retryAfter: 10,
    });
    vi.setSystemTime(new Date("2026-12-07T10:00:10.000Z"));
    expect(await store.consume(KEY, options)).toEqual(ALLOWED);
  });

  test.prop(
    [
      fc.integer({ min: 1, max: 20 }),
      fc.integer({ min: 1, max: 3600 }),
      fc.integer({ min: 1, max: 20 }),
    ],
    { numRuns: 50 },
  )(
    "allows exactly max calls in a window, then blocks with retryAfter in 1..window",
    async (max, window, extra) => {
      const time = clock();
      const store = createMemoryRateLimitStorage(time.now);
      for (let call = 1; call <= max + extra; call += 1) {
        const result = await store.consume(KEY, { window, max });
        if (call <= max) {
          expect(result).toEqual(ALLOWED);
        } else {
          expect(result).toEqual({ allowed: false, retryAfter: window });
        }
      }
    },
  );

  test.prop(
    [fc.integer({ min: 1, max: 100 }), fc.integer({ min: 1, max: 99 })],
    { numRuns: 50 },
  )(
    "reports retryAfter as an integer within 1..window while blocked",
    async (window, elapsedSeconds) => {
      fc.pre(elapsedSeconds < window);
      const time = clock();
      const store = createMemoryRateLimitStorage(time.now);
      await store.consume(KEY, { window, max: 1 });
      time.advance(elapsedSeconds * 1000 + 1);

      const result = await store.consume(KEY, { window, max: 1 });

      expect(result.allowed).toBe(false);
      expect(Number.isInteger(result.retryAfter)).toBe(true);
      expect(result.retryAfter).toBeGreaterThanOrEqual(1);
      expect(result.retryAfter).toBeLessThanOrEqual(window);
    },
  );
});

describe("createMemoryRateLimitStorage memory bound", () => {
  type Sized = ReturnType<typeof createMemoryRateLimitStorage> & {
    size(): number;
  };
  const options = { window: 10, max: 3 };

  function sized(now: () => number): Sized {
    return createMemoryRateLimitStorage(now) as Sized;
  }

  it("starts empty and counts one entry per key seen", async () => {
    const time = clock();
    const store = sized(time.now);

    expect(store.size()).toBe(0);
    await store.consume("203.0.113.1/sign-in/email", options);
    await store.consume("203.0.113.2/sign-in/email", options);
    await store.consume("203.0.113.2/sign-in/email", options);

    expect(store.size()).toBe(2);
  });

  it("drops expired entries of keys never requested again when another key is consumed", async () => {
    const time = clock();
    const store = sized(time.now);
    for (let ip = 1; ip <= 5; ip += 1) {
      await store.consume(`203.0.113.${ip}/sign-in/email`, options);
    }
    expect(store.size()).toBe(5);

    time.advance(10_000);
    await store.consume("203.0.113.99/sign-in/email", options);

    expect(store.size()).toBe(1);
  });

  it("keeps entries that have not expired yet", async () => {
    const time = clock();
    const store = sized(time.now);
    await store.consume("203.0.113.1/sign-in/email", options);
    time.advance(5_000);
    await store.consume("203.0.113.2/sign-in/email", options);

    time.advance(5_000);
    await store.consume("203.0.113.3/sign-in/email", options);

    expect(store.size()).toBe(2);
  });

  it("keeps a blocked key blocked while pruning others", async () => {
    const time = clock();
    const store = sized(time.now);
    for (let i = 0; i < 3; i += 1) {
      await store.consume(KEY, options);
    }
    await store.consume("203.0.113.50/sign-in/email", { window: 1, max: 3 });
    time.advance(2_000);

    expect(await store.consume(KEY, options)).toEqual({
      allowed: false,
      retryAfter: 8,
    });
    expect(store.size()).toBe(1);
  });

  it("respects the window of each entry, not the window of the current call", async () => {
    const time = clock();
    const store = sized(time.now);
    await store.consume("203.0.113.1/sign-in/email", { window: 60, max: 3 });
    time.advance(20_000);

    await store.consume("203.0.113.2/sign-in/email", options);

    expect(store.size()).toBe(2);
  });
});
