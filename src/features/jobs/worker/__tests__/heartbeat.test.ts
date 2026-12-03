// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TTL_SECONDS,
  heartbeatKey,
  startHeartbeat,
  type HeartbeatClient,
} from "../heartbeat";

interface Write {
  key: string;
  mode: string;
  seconds: number;
}

function fakeRedis() {
  const writes: Write[] = [];
  const keys = new Set<string>();
  const client: HeartbeatClient = {
    async set(key, _value, mode, seconds) {
      writes.push({ key, mode, seconds });
      keys.add(key);
      return "OK";
    },
    async del(key) {
      const existed = keys.delete(key);
      return existed ? 1 : 0;
    },
  };
  return { client, writes, keys };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("heartbeat constants", () => {
  it("writes every 10 s with a 30 s TTL", () => {
    expect(HEARTBEAT_INTERVAL_MS).toBe(10_000);
    expect(HEARTBEAT_TTL_SECONDS).toBe(30);
  });
});

describe("heartbeatKey", () => {
  it("is <prefix>:workers:<host>-<pid>", () => {
    expect(heartbeatKey({ prefix: "app", host: "worker-7f9", pid: 42 })).toBe(
      "app:workers:worker-7f9-42",
    );
  });
});

describe("startHeartbeat", () => {
  it("writes the key with a 30 s expiry before it resolves", async () => {
    const redis = fakeRedis();

    const heartbeat = await startHeartbeat({
      client: redis.client,
      prefix: "app",
      host: "h",
      pid: 1,
    });

    expect(redis.writes).toStrictEqual([
      { key: "app:workers:h-1", mode: "EX", seconds: 30 },
    ]);
    await heartbeat.stop();
  });

  it("rewrites the key every 10 s", async () => {
    const redis = fakeRedis();
    const heartbeat = await startHeartbeat({
      client: redis.client,
      prefix: "app",
      host: "h",
      pid: 1,
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(redis.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(redis.writes).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(redis.writes).toHaveLength(3);
    await heartbeat.stop();
  });

  it("removes the key on stop and writes no more", async () => {
    const redis = fakeRedis();
    const heartbeat = await startHeartbeat({
      client: redis.client,
      prefix: "app",
      host: "h",
      pid: 1,
    });

    await heartbeat.stop();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(redis.keys.has("app:workers:h-1")).toBe(false);
    expect(redis.writes).toHaveLength(1);
  });

  it("keeps beating after a failed write", async () => {
    const redis = fakeRedis();
    let attempts = 0;
    const flaky: HeartbeatClient = {
      async set(key, value, mode, seconds) {
        attempts += 1;
        if (attempts === 2) {
          throw new Error("redis down");
        }
        return redis.client.set(key, value, mode, seconds);
      },
      del: (key) => redis.client.del(key),
    };
    const heartbeat = await startHeartbeat({
      client: flaky,
      prefix: "app",
      host: "h",
      pid: 1,
      log: { debug() {}, info() {}, warn() {}, error() {} },
    });

    await vi.advanceTimersByTimeAsync(20_000);

    expect(attempts).toBe(3);
    expect(redis.writes).toHaveLength(2);
    await heartbeat.stop();
  });

  it("logs a warning when a tick fails to write and keeps running", async () => {
    const warn = vi.fn();
    let attempts = 0;
    const client: HeartbeatClient = {
      async set() {
        attempts += 1;
        if (attempts === 2) {
          throw new Error("redis down");
        }
        return "OK";
      },
      async del() {
        return 1;
      },
    };
    const heartbeat = await startHeartbeat({
      client,
      prefix: "app",
      host: "h",
      pid: 1,
      log: { debug() {}, info() {}, warn, error() {} },
    });

    await vi.advanceTimersByTimeAsync(10_000);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("jobs worker heartbeat write failed", {
      err: expect.objectContaining({ message: "redis down" }),
    });
    await heartbeat.stop();
  });
});
