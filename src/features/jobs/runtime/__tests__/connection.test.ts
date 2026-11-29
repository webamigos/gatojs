// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type Redis from "ioredis";
import {
  consumerConnection,
  producerConnection,
  redisClient,
  throttledErrorLogger,
} from "../connection";

const LOCAL = "redis://localhost:6379";

const openClients: Redis[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const client of openClients.splice(0)) {
    client.disconnect();
  }
});

function tracked(client: Redis): Redis {
  openClients.push(client);
  return client;
}

describe("redisClient", () => {
  it("builds a TLS client from a rediss:// URL with the connection options, without connecting", () => {
    const client = tracked(
      redisClient(
        producerConnection({
          REDIS_URL: "rediss://:pw@redis.example.com:6380/2",
          REDIS_PASSWORD: undefined,
        }),
      ),
    );

    expect(client.options.tls).toBeTruthy();
    expect(client.options).toMatchObject({
      host: "redis.example.com",
      port: 6380,
      db: 2,
      password: "pw",
      lazyConnect: true,
      commandTimeout: 5000,
      maxRetriesPerRequest: 3,
    });
    expect(client.status).toBe("wait");
  });

  it("builds a plain client from a redis:// URL", () => {
    const client = tracked(
      redisClient(
        producerConnection({
          REDIS_URL: "redis://cache.example.com:6390/1",
          REDIS_PASSWORD: "secret",
        }),
      ),
    );

    expect(client.options.tls).toBeUndefined();
    expect(client.options).toMatchObject({
      host: "cache.example.com",
      port: 6390,
      db: 1,
      password: "secret",
      lazyConnect: true,
    });
    expect(client.status).toBe("wait");
  });

  it("keeps the consumer's unlimited retries", () => {
    const client = tracked(
      redisClient(
        consumerConnection({
          REDIS_URL: "redis://cache.example.com:6390",
          REDIS_PASSWORD: undefined,
        }),
      ),
    );

    expect(client.options.maxRetriesPerRequest).toBeNull();
    expect(client.options.host).toBe("cache.example.com");
    expect(client.status).toBe("wait");
  });
});

describe("producerConnection", () => {
  it("bounds retries and command time and passes REDIS_PASSWORD", () => {
    expect(
      producerConnection({ REDIS_URL: LOCAL, REDIS_PASSWORD: "pw" }),
    ).toStrictEqual({
      url: "redis://localhost:6379",
      options: {
        lazyConnect: true,
        maxRetriesPerRequest: 3,
        commandTimeout: 5000,
        password: "pw",
      },
    });
  });

  it("has no password key when REDIS_PASSWORD is undefined", () => {
    const connection = producerConnection({
      REDIS_URL: LOCAL,
      REDIS_PASSWORD: undefined,
    });

    expect(connection).toStrictEqual({
      url: "redis://localhost:6379",
      options: {
        lazyConnect: true,
        maxRetriesPerRequest: 3,
        commandTimeout: 5000,
      },
    });
    expect("password" in connection.options).toBe(false);
  });

  it("does not send REDIS_PASSWORD when the URL has its own password", () => {
    const connection = producerConnection({
      REDIS_URL: "redis://:inurl@h:6379",
      REDIS_PASSWORD: "pw",
    });

    expect(connection.url).toBe("redis://:inurl@h:6379");
    expect("password" in connection.options).toBe(false);
  });
});

describe("consumerConnection", () => {
  it("retries forever, has no command timeout and passes REDIS_PASSWORD", () => {
    expect(
      consumerConnection({ REDIS_URL: LOCAL, REDIS_PASSWORD: "pw" }),
    ).toStrictEqual({
      url: "redis://localhost:6379",
      options: {
        lazyConnect: true,
        maxRetriesPerRequest: null,
        password: "pw",
      },
    });
  });

  it("has no password key when REDIS_PASSWORD is undefined", () => {
    const connection = consumerConnection({
      REDIS_URL: LOCAL,
      REDIS_PASSWORD: undefined,
    });

    expect(connection.options).toStrictEqual({
      lazyConnect: true,
      maxRetriesPerRequest: null,
    });
  });

  it("does not send REDIS_PASSWORD when the URL has its own password", () => {
    const connection = consumerConnection({
      REDIS_URL: "redis://:inurl@h:6379",
      REDIS_PASSWORD: "pw",
    });

    expect("password" in connection.options).toBe(false);
  });

  it("keeps a rediss:// URL as given", () => {
    expect(
      consumerConnection({
        REDIS_URL: "rediss://cache.example.com:6380",
        REDIS_PASSWORD: undefined,
      }).url,
    ).toBe("rediss://cache.example.com:6380");
  });
});

describe("throttledErrorLogger", () => {
  function clock(start = 0) {
    let current = start;
    return {
      now: () => current,
      set: (value: number) => {
        current = value;
      },
    };
  }

  it("logs the first error and counts the suppressed ones in the next log", () => {
    const log = vi.fn();
    const time = clock();
    const onError = throttledErrorLogger(log, {
      intervalMs: 1000,
      now: time.now,
    });

    onError(new Error("connect ECONNREFUSED"));
    time.set(100);
    onError(new Error("connect ECONNREFUSED"));
    time.set(500);
    onError(new Error("connect ECONNREFUSED"));

    expect(log.mock.calls).toEqual([
      ["redis connection error", { error: "connect ECONNREFUSED" }],
    ]);

    time.set(1000);
    onError(new Error("connection lost"));

    expect(log.mock.calls).toEqual([
      ["redis connection error", { error: "connect ECONNREFUSED" }],
      ["redis connection error", { error: "connection lost", suppressed: 2 }],
    ]);

    time.set(1500);
    onError(new Error("connection lost"));

    expect(log).toHaveBeenCalledTimes(2);

    time.set(2000);
    onError(new Error("connection lost again"));

    expect(log.mock.calls[2]).toEqual([
      "redis connection error",
      { error: "connection lost again", suppressed: 1 },
    ]);
  });

  it("suppresses an error 1 ms before the interval ends", () => {
    const log = vi.fn();
    const time = clock();
    const onError = throttledErrorLogger(log, {
      intervalMs: 1000,
      now: time.now,
    });

    onError(new Error("a"));
    time.set(999);
    onError(new Error("b"));

    expect(log).toHaveBeenCalledTimes(1);

    time.set(1000);
    onError(new Error("c"));

    expect(log.mock.calls[1]).toEqual([
      "redis connection error",
      { error: "c", suppressed: 1 },
    ]);
  });

  it("measures the interval from the last logged error, not from the first", () => {
    const log = vi.fn();
    const time = clock(5000);
    const onError = throttledErrorLogger(log, {
      intervalMs: 1000,
      now: time.now,
    });

    onError(new Error("a"));
    time.set(6000);
    onError(new Error("b"));
    time.set(6999);
    onError(new Error("c"));

    expect(log).toHaveBeenCalledTimes(2);
  });

  it("uses a 60000 ms interval and Date.now by default", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-28T10:00:00.000Z"));
    const log = vi.fn();
    const onError = throttledErrorLogger(log);

    onError(new Error("a"));
    vi.setSystemTime(new Date("2026-11-28T10:00:59.999Z"));
    onError(new Error("b"));

    expect(log).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date("2026-11-28T10:01:00.000Z"));
    onError(new Error("c"));

    expect(log.mock.calls).toEqual([
      ["redis connection error", { error: "a" }],
      ["redis connection error", { error: "c", suppressed: 1 }],
    ]);
  });
});
