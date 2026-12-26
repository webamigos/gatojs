import { describe, expect, it, vi } from "vitest";
import { integrationRun } from "../integration-run";

type Reader = (url: string) => Promise<number | null>;

const DATABASE_URL = "postgresql://db.example:5433/shop_test";

function readers(databases: number | null, connections: number | null) {
  return {
    readRedisDatabases: vi.fn<Reader>(async () => databases),
    readFreeConnections: vi.fn<Reader>(async () => connections),
  };
}

function env(workers?: string, redis = "redis://cache.example:6380/0") {
  return {
    INTEGRATION_WORKERS: workers,
    INTEGRATION_DATABASE_URL: DATABASE_URL,
    INTEGRATION_REDIS_URL: redis,
  };
}

describe("integrationRun", () => {
  it("runs the 4 processes of the default without a reason", async () => {
    const run = await integrationRun(env(), readers(16, 97));

    expect(run.workers).toBe(4);
    expect(run.redisDatabases).toBe(16);
    expect(run.reason).toBeUndefined();
  });

  it("runs the requested number from the last Redis database", async () => {
    const run = await integrationRun(
      env("8", "redis://cache.example:6380/15"),
      readers(16, 160),
    );

    expect(run.workers).toBe(8);
    expect(run.redisDatabases).toBe(16);
    expect(run.reason).toBeUndefined();
  });

  it("asks the servers of the integration addresses", async () => {
    const servers = readers(16, 97);

    await integrationRun(env(), servers);

    expect(
      servers.readRedisDatabases.mock.calls.map(([url]) => new URL(url).host),
    ).toEqual(["cache.example:6380"]);
    expect(
      servers.readFreeConnections.mock.calls.map(([url]) => new URL(url).host),
    ).toEqual(["db.example:5433"]);
  });

  it.each([
    [
      "4",
      57,
      "Integration tests run in 1 process: PostgreSQL has room for 57 more connections and 4 processes need 80.",
    ],
    [
      "4",
      79,
      "Integration tests run in 1 process: PostgreSQL has room for 79 more connections and 4 processes need 80.",
    ],
    [
      "8",
      97,
      "Integration tests run in 1 process: PostgreSQL has room for 97 more connections and 8 processes need 160.",
    ],
  ])(
    "falls back to 1 process when %s do not fit in %i connections",
    async (workers, connections, reason) => {
      const run = await integrationRun(env(workers), readers(16, connections));

      expect(run.workers).toBe(1);
      expect(run.redisDatabases).toBe(16);
      expect(run.reason).toBe(reason);
    },
  );

  it.each([
    [
      "4",
      2,
      "Integration tests run in 1 process: Redis has 2 databases and 4 processes need 4.",
    ],
    [
      "16",
      15,
      "Integration tests run in 1 process: Redis has 15 databases and 16 processes need 16.",
    ],
  ])(
    "falls back to 1 process when %s do not fit in %i Redis databases",
    async (workers, databases, reason) => {
      const run = await integrationRun(env(workers), readers(databases, 400));

      expect(run.workers).toBe(1);
      expect(run.redisDatabases).toBe(databases);
      expect(run.reason).toBe(reason);
    },
  );

  it.each([
    [
      "4",
      2,
      4,
      "Integration tests run in 1 process: Redis database 2 of 4 leaves no room for 4 processes.",
    ],
    [
      "10",
      8,
      16,
      "Integration tests run in 1 process: Redis database 8 of 16 leaves no room for 10 processes.",
    ],
  ])(
    "falls back to 1 process when %s do not fit around Redis database %i of %i",
    async (workers, base, databases, reason) => {
      const run = await integrationRun(
        env(workers, `redis://cache.example:6380/${base}`),
        readers(databases, 400),
      );

      expect(run.workers).toBe(1);
      expect(run.redisDatabases).toBe(databases);
      expect(run.reason).toBe(reason);
    },
  );

  it("gives no reason when 1 process was requested and the servers are full", async () => {
    const run = await integrationRun(env("1"), readers(1, 0));

    expect(run.workers).toBe(1);
    expect(run.reason).toBeUndefined();
  });

  it("keeps the requested number when PostgreSQL does not answer", async () => {
    const run = await integrationRun(env("6"), readers(16, null));

    expect(run.workers).toBe(6);
    expect(run.reason).toBeUndefined();
  });

  it("still counts the Redis databases when PostgreSQL does not answer", async () => {
    const run = await integrationRun(env(), readers(2, null));

    expect(run.workers).toBe(1);
    expect(run.reason).toBe(
      "Integration tests run in 1 process: Redis has 2 databases and 4 processes need 4.",
    );
  });

  it.each(["redis://cache.example:6380/0", undefined, ""])(
    "counts only the connections when Redis at %j does not answer",
    async (redis) => {
      const servers = {
        INTEGRATION_DATABASE_URL: DATABASE_URL,
        INTEGRATION_REDIS_URL: redis,
      };
      const enough = await integrationRun(servers, readers(null, 80));
      const tooFew = await integrationRun(servers, readers(null, 79));

      expect(enough.workers).toBe(4);
      expect(enough.reason).toBeUndefined();
      expect(tooFew.workers).toBe(1);
      expect(tooFew.reason).toBe(
        "Integration tests run in 1 process: PostgreSQL has room for 79 more connections and 4 processes need 80.",
      );
    },
  );

  it("keeps the requested number when no server answers", async () => {
    const run = await integrationRun(env(), readers(null, null));

    expect(run.workers).toBe(4);
    expect(run.reason).toBeUndefined();
  });

  it("does not fail when the readers fail", async () => {
    const refused: Reader = () => Promise.reject(new Error("ECONNREFUSED"));

    const run = await integrationRun(env(), {
      readRedisDatabases: refused,
      readFreeConnections: refused,
    });

    expect(run.workers).toBe(4);
    expect(run.reason).toBeUndefined();
  });

  it.each(["0", "17", "many"])(
    "rejects INTEGRATION_WORKERS=%s before it asks a server",
    async (workers) => {
      const servers = readers(16, 97);

      await expect(
        (async () => integrationRun(env(workers), servers))(),
      ).rejects.toThrow(
        new Error(
          `INTEGRATION_WORKERS must be a whole number from 1 to 16 (got: "${workers}")`,
        ),
      );
      expect(servers.readRedisDatabases).not.toHaveBeenCalled();
      expect(servers.readFreeConnections).not.toHaveBeenCalled();
    },
  );
});
