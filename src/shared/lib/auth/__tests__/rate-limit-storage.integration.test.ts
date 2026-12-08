import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMemoryRateLimitStorage } from "../memory-rate-limit-storage";
import { createRedisRateLimitStorage } from "../rate-limit-storage";

const REDIS_URL = process.env.INTEGRATION_REDIS_URL ?? "redis://localhost:6390";
const KEY_A = "203.0.113.7/sign-in/email";
const KEY_B = "203.0.113.8/sign-in/email";
const OPTIONS = { window: 10, max: 3 };
const ALLOWED = { allowed: true, retryAfter: null };

describe("createRedisRateLimitStorage on a real Redis", () => {
  let redis: Redis;

  function storage(prefix?: string) {
    return createRedisRateLimitStorage({
      client: redis,
      fallback: createMemoryRateLimitStorage(),
      ...(prefix === undefined ? {} : { prefix }),
    });
  }

  async function clean() {
    const keys = [
      ...(await redis.keys("gato:rate-limit:203.0.113.*")),
      ...(await redis.keys("custom-prefix:203.0.113.*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
    await redis.ping();
    await clean();
  });

  afterEach(clean);

  afterAll(async () => {
    await redis.quit();
  });

  it("allows the first 3 calls", async () => {
    const limiter = storage();

    expect(await limiter.consume(KEY_A, OPTIONS)).toEqual(ALLOWED);
    expect(await limiter.consume(KEY_A, OPTIONS)).toEqual(ALLOWED);
    expect(await limiter.consume(KEY_A, OPTIONS)).toEqual(ALLOWED);
  });

  it("blocks the 4th call with retryAfter 10", async () => {
    const limiter = storage();
    for (let i = 0; i < 3; i += 1) {
      await limiter.consume(KEY_A, OPTIONS);
    }

    expect(await limiter.consume(KEY_A, OPTIONS)).toEqual({
      allowed: false,
      retryAfter: 10,
    });
  });

  it("stores the count under the prefixed key with a TTL of the window", async () => {
    await storage().consume(KEY_A, OPTIONS);

    expect(await redis.get("gato:rate-limit:203.0.113.7/sign-in/email")).toBe(
      "1",
    );
    const pttl = await redis.pttl("gato:rate-limit:203.0.113.7/sign-in/email");
    expect(pttl).toBeGreaterThanOrEqual(9000);
    expect(pttl).toBeLessThanOrEqual(10_000);
    expect(await redis.exists(KEY_A)).toBe(0);
  });

  it("honours a custom prefix", async () => {
    await storage("custom-prefix:").consume(KEY_A, OPTIONS);

    expect(await redis.get("custom-prefix:203.0.113.7/sign-in/email")).toBe(
      "1",
    );
    expect(
      await redis.exists("gato:rate-limit:203.0.113.7/sign-in/email"),
    ).toBe(0);
  });

  it("does not reset the TTL on later hits or on blocked calls", async () => {
    const limiter = storage();
    for (let i = 0; i < 3; i += 1) {
      await limiter.consume(KEY_A, OPTIONS);
    }
    const key = "gato:rate-limit:203.0.113.7/sign-in/email";
    await redis.pexpire(key, 2200);

    const blocked = await limiter.consume(KEY_A, OPTIONS);

    expect(blocked).toEqual({ allowed: false, retryAfter: 3 });
    expect(await redis.pttl(key)).toBeLessThanOrEqual(2200);
  });

  it("allows again and restarts the count at 1 after the window expires", async () => {
    const limiter = storage();
    for (let i = 0; i < 4; i += 1) {
      await limiter.consume(KEY_A, OPTIONS);
    }
    const key = "gato:rate-limit:203.0.113.7/sign-in/email";
    await redis.pexpire(key, 1);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(await limiter.consume(KEY_A, OPTIONS)).toEqual(ALLOWED);
    expect(await redis.get(key)).toBe("1");
  });

  it("allows exactly 3 of 10 parallel calls on one key", async () => {
    const limiter = storage();

    const results = await Promise.all(
      Array.from({ length: 10 }, () => limiter.consume(KEY_A, OPTIONS)),
    );

    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => !r.allowed)).toHaveLength(7);
  });

  it("counts different keys independently", async () => {
    const limiter = storage();

    const results = [];
    for (let i = 0; i < 3; i += 1) {
      results.push(await limiter.consume(KEY_A, OPTIONS));
      results.push(await limiter.consume(KEY_B, OPTIONS));
    }

    expect(results).toEqual([
      ALLOWED,
      ALLOWED,
      ALLOWED,
      ALLOWED,
      ALLOWED,
      ALLOWED,
    ]);
  });

  it("applies the window given per call as the TTL", async () => {
    await storage().consume(KEY_A, { window: 60, max: 3 });

    const pttl = await redis.pttl("gato:rate-limit:203.0.113.7/sign-in/email");
    expect(pttl).toBeGreaterThanOrEqual(59_000);
    expect(pttl).toBeLessThanOrEqual(60_000);
  });
});
