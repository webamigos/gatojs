import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const constructed: Array<{ url: unknown; options: unknown }> = [];

function mockIoredis() {
  constructed.length = 0;
  vi.doMock("ioredis", () => {
    class Redis {
      constructor(url: unknown, options: unknown) {
        constructed.push({ url, options });
      }
      eval = vi.fn();
    }
    return { Redis, default: Redis };
  });
}

function mockIoredisThatMustNotLoad() {
  vi.doMock("ioredis", () => {
    throw new Error("ioredis must not be imported without REDIS_URL");
  });
}

async function loadClient() {
  vi.resetModules();
  return import("../client");
}

describe("getRedisClient", () => {
  const original = process.env.REDIS_URL;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock("ioredis");
    if (original === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = original;
    }
  });

  it("returns null and never imports ioredis when REDIS_URL is unset", async () => {
    delete process.env.REDIS_URL;
    mockIoredisThatMustNotLoad();
    const { getRedisClient } = await loadClient();

    await expect(getRedisClient()).resolves.toBeNull();
    await expect(getRedisClient()).resolves.toBeNull();
  });

  it("returns null and never imports ioredis when REDIS_URL is an empty string", async () => {
    process.env.REDIS_URL = "";
    mockIoredisThatMustNotLoad();
    const { getRedisClient } = await loadClient();

    await expect(getRedisClient()).resolves.toBeNull();
  });

  it("does not import ioredis when the client module is loaded", async () => {
    process.env.REDIS_URL = "redis://localhost:6390";
    mockIoredisThatMustNotLoad();

    await expect(loadClient()).resolves.toBeDefined();
  });

  it("returns the same instance on every call", async () => {
    process.env.REDIS_URL = "redis://localhost:6390";
    mockIoredis();
    const { getRedisClient } = await loadClient();

    const first = await getRedisClient();
    const second = await getRedisClient();

    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(constructed).toHaveLength(1);
  });

  it("creates a single client for concurrent first calls", async () => {
    process.env.REDIS_URL = "redis://localhost:6390";
    mockIoredis();
    const { getRedisClient } = await loadClient();

    const [a, b, c] = await Promise.all([
      getRedisClient(),
      getRedisClient(),
      getRedisClient(),
    ]);

    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(constructed).toHaveLength(1);
  });

  it("connects lazily to REDIS_URL with one retry per request and a command timeout", async () => {
    process.env.REDIS_URL = "redis://localhost:6390";
    mockIoredis();
    const { getRedisClient } = await loadClient();

    await getRedisClient();

    expect(constructed[0]?.url).toBe("redis://localhost:6390");
    expect(constructed[0]?.options).toMatchObject({
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      commandTimeout: expect.any(Number),
    });
  });
});

describe("getRedisClient with a blank REDIS_URL", () => {
  const original = process.env.REDIS_URL;

  afterEach(() => {
    vi.doUnmock("ioredis");
    if (original === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = original;
    }
  });

  it.each(["   ", "\t", " \n "])(
    "returns null and never imports ioredis for %j",
    async (value) => {
      process.env.REDIS_URL = value;
      mockIoredisThatMustNotLoad();
      const { getRedisClient, isRedisConfigured } = await loadClient();

      await expect(getRedisClient()).resolves.toBeNull();
      expect(isRedisConfigured()).toBe(false);
    },
  );

  it("isRedisConfigured is true for a real URL", async () => {
    process.env.REDIS_URL = "redis://localhost:6390";
    const { isRedisConfigured } = await loadClient();

    expect(isRedisConfigured()).toBe(true);
  });
});
