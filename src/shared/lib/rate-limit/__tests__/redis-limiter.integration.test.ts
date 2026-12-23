import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createRedisLimiter } from "../redis-limiter";

const REDIS_URL = process.env.INTEGRATION_REDIS_URL ?? "redis://localhost:6390";
const PREFIX = "gato:rate-limit:limiter-test:";
const OTHER_PREFIX = "gato:rate-limit:limiter-test-other:";
const RULE = { windowSeconds: 60, max: 3 };

describe("createRedisLimiter on a real Redis", () => {
  let redis: Redis;
  let secondRedis: Redis;

  function twoInstances() {
    return {
      first: createRedisLimiter({ client: redis, prefix: PREFIX }),
      second: createRedisLimiter({ client: secondRedis, prefix: PREFIX }),
    };
  }

  async function clean() {
    const keys = await redis.keys("gato:rate-limit:limiter-test*");
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
    secondRedis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
    await redis.ping();
    await secondRedis.ping();
    await clean();
  });

  afterEach(clean);

  afterAll(async () => {
    await redis.quit();
    await secondRedis.quit();
  });

  it("counts down one quota over two instances, then refuses the 4th and 5th call", async () => {
    const { first, second } = twoInstances();

    expect(await first.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(await second.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    expect(await first.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 0,
      resetSeconds: 60,
    });
    expect(await second.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
    expect(await first.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
  });

  it("peeks at an unknown key twice with the full quota and writes nothing", async () => {
    const { first, second } = twoInstances();

    expect(await first.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 3,
      resetSeconds: 60,
    });
    expect(await second.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 3,
      resetSeconds: 60,
    });
    expect(await redis.exists("gato:rate-limit:limiter-test:a")).toBe(0);
  });

  it("peeks without counting, and says no once the quota is used up", async () => {
    const { first, second } = twoInstances();
    await first.consume("a", RULE);
    await first.consume("a", RULE);

    expect(await second.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    expect(await redis.get("gato:rate-limit:limiter-test:a")).toBe("2");

    await first.consume("a", RULE);

    expect(await second.peek("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
    expect(await redis.get("gato:rate-limit:limiter-test:a")).toBe("3");
  });

  it("peeks past the quota without a negative remaining", async () => {
    const { first } = twoInstances();
    await redis.set("gato:rate-limit:limiter-test:a", "7", "PX", 26_900);

    expect(await first.peek("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 27,
    });
  });

  it("stores the count under the prefixed key with a TTL of the window", async () => {
    const { first } = twoInstances();

    await first.consume("a", RULE);

    expect(await redis.get("gato:rate-limit:limiter-test:a")).toBe("1");
    const ttl = await redis.pttl("gato:rate-limit:limiter-test:a");
    expect(ttl).toBeGreaterThanOrEqual(59_000);
    expect(ttl).toBeLessThanOrEqual(60_000);
    expect(await redis.exists("a")).toBe(0);
  });

  it("applies the window given per call as the TTL", async () => {
    const { first } = twoInstances();

    await first.consume("a", { windowSeconds: 10, max: 3 });

    const ttl = await redis.pttl("gato:rate-limit:limiter-test:a");
    expect(ttl).toBeGreaterThanOrEqual(9_000);
    expect(ttl).toBeLessThanOrEqual(10_000);
  });

  it("does not restart the window on a later, refused or peeked call", async () => {
    const { first } = twoInstances();
    await first.consume("a", RULE);
    await first.consume("a", RULE);
    await redis.pexpire("gato:rate-limit:limiter-test:a", 26_900);

    expect(await first.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 0,
      resetSeconds: 27,
    });
    expect(await first.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 27,
    });
    await first.peek("a", RULE);
    expect(
      await redis.pttl("gato:rate-limit:limiter-test:a"),
    ).toBeLessThanOrEqual(26_900);
  });

  it("starts again at 1 after the window has expired", async () => {
    const { first } = twoInstances();
    await redis.set("gato:rate-limit:limiter-test:a", "4", "PX", 1);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(await first.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(await redis.get("gato:rate-limit:limiter-test:a")).toBe("1");
  });

  it("gives a counter that lost its TTL a new window instead of refusing for ever", async () => {
    const { first } = twoInstances();
    await redis.set("gato:rate-limit:limiter-test:a", "7");

    expect(await first.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
    expect(
      await redis.pttl("gato:rate-limit:limiter-test:a"),
    ).toBeGreaterThanOrEqual(59_000);
  });

  it("peeks at a counter without a TTL as a full window", async () => {
    const { first } = twoInstances();
    await redis.set("gato:rate-limit:limiter-test:a", "7");

    expect(await first.peek("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
  });

  it("allows exactly 10 of 50 parallel calls over two instances", async () => {
    const { first, second } = twoInstances();
    const rule = { windowSeconds: 60, max: 10 };

    const results = await Promise.all(
      Array.from({ length: 25 }, () => [
        first.consume("a", rule),
        second.consume("a", rule),
      ]).flat(),
    );

    expect(results).toHaveLength(50);
    expect(results.filter((result) => result.allowed)).toHaveLength(10);
    expect(await redis.get("gato:rate-limit:limiter-test:a")).toBe("50");
    expect(await redis.pttl("gato:rate-limit:limiter-test:a")).toBeGreaterThan(
      0,
    );
  });

  it("counts other keys and other prefixes on their own", async () => {
    const { first } = twoInstances();
    const otherApp = createRedisLimiter({
      client: redis,
      prefix: OTHER_PREFIX,
    });
    await first.consume("a", RULE);
    await first.consume("a", RULE);
    await first.consume("a", RULE);

    expect(await first.consume("b", RULE)).toMatchObject({ remaining: 2 });
    expect(await otherApp.consume("a", RULE)).toMatchObject({ remaining: 2 });
    expect(await first.consume("a", RULE)).toMatchObject({ allowed: false });
  });
});
