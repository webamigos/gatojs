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

describe("getRedisClient authentication", () => {
  const originalUrl = process.env.REDIS_URL;
  const originalPassword = process.env.REDIS_PASSWORD;

  function restore(name: string, value: string | undefined) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }

  afterEach(() => {
    vi.doUnmock("ioredis");
    restore("REDIS_URL", originalUrl);
    restore("REDIS_PASSWORD", originalPassword);
  });

  async function optionsFor(url: string, password: string | undefined) {
    process.env.REDIS_URL = url;
    restore("REDIS_PASSWORD", password);
    mockIoredis();
    const { getRedisClient } = await loadClient();
    await getRedisClient();
    return constructed[0]?.options as { password?: string };
  }

  it("passes REDIS_PASSWORD as the password when the URL has none", async () => {
    const options = await optionsFor("redis://localhost:6390", "s3cret-pass");

    expect(options.password).toBe("s3cret-pass");
  });

  it("lets a password in the URL win over REDIS_PASSWORD", async () => {
    const options = await optionsFor(
      "redis://:url-secret@localhost:6390",
      "s3cret-pass",
    );

    expect(options.password).toBeUndefined();
  });

  it("passes no password when REDIS_PASSWORD is unset", async () => {
    const options = await optionsFor("redis://localhost:6390", undefined);

    expect(options.password).toBeUndefined();
  });

  it.each(["", "   "])(
    "passes no password for a blank REDIS_PASSWORD %j",
    async (blank) => {
      const options = await optionsFor("redis://localhost:6390", blank);

      expect(options.password).toBeUndefined();
    },
  );

  it("still passes the URL untouched, without the password in it", async () => {
    await optionsFor("rediss://cache.example.com:6380", "s3cret-pass");

    expect(constructed[0]?.url).toBe("rediss://cache.example.com:6380");
  });
});
