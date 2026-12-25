import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEYS_ASSIGNED_BY_SETUP = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "APP_URL",
  "EMAIL_FROM",
  "API_KEY_PEPPER",
  "ENCRYPTION_MASTER_KEY",
  "STORAGE_PROVIDER",
  "S3_ENDPOINT",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_BUCKET",
  "S3_FORCE_PATH_STYLE",
  "MULTI_ORG",
  "AUTH_PUBLIC_SIGNUP",
  "REDIS_URL",
];

async function loadSetupEnv(
  logLevel: string | undefined,
  testLogLevel?: string,
) {
  for (const key of KEYS_ASSIGNED_BY_SETUP) {
    vi.stubEnv(key, "before");
  }
  vi.stubEnv("LOG_LEVEL", logLevel);
  vi.stubEnv("TEST_LOG_LEVEL", testLogLevel);
  vi.resetModules();
  await import("../setup-env");
}

interface WorkerInput {
  pool: string;
  database?: string;
  dbPort?: string;
  redis?: string;
  workers?: string;
  redisDatabases?: string;
}

async function startWorker({
  pool,
  database,
  dbPort,
  redis,
  workers = "4",
  redisDatabases = "16",
}: WorkerInput) {
  vi.stubEnv("VITEST_POOL_ID", pool);
  vi.stubEnv("INTEGRATION_RUN_WORKERS", workers);
  vi.stubEnv("INTEGRATION_RUN_REDIS_DATABASES", redisDatabases);
  vi.stubEnv("INTEGRATION_DATABASE_URL", database);
  vi.stubEnv("DB_PORT", dbPort);
  vi.stubEnv("INTEGRATION_REDIS_URL", redis);
  vi.resetModules();
  await import("../setup-env");
}

async function evaluateAgain(): Promise<void> {
  vi.resetModules();
  await import("../setup-env");
}

function redisIndexOf(url: string | undefined): number {
  return Number(new URL(url ?? "").pathname.slice(1));
}

let environment: NodeJS.ProcessEnv;
let globals: PropertyKey[];

beforeEach(() => {
  environment = { ...process.env };
  globals = Reflect.ownKeys(globalThis);
});

afterEach(() => {
  vi.unstubAllEnvs();
  Object.keys(process.env)
    .filter((key) => !(key in environment))
    .forEach((key) => Reflect.deleteProperty(process.env, key));
  Object.assign(process.env, environment);
  Reflect.ownKeys(globalThis)
    .filter((key) => !globals.includes(key))
    .forEach((key) => Reflect.deleteProperty(globalThis, key));
});

describe("integration setup-env", () => {
  it("silences the logger when neither LOG_LEVEL nor TEST_LOG_LEVEL is set", async () => {
    await loadSetupEnv(undefined);

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("ignores a LOG_LEVEL=info coming from an env file when TEST_LOG_LEVEL is not set", async () => {
    await loadSetupEnv("info");

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("uses TEST_LOG_LEVEL=debug as the logger level", async () => {
    await loadSetupEnv("info", "debug");

    expect(process.env.LOG_LEVEL).toBe("debug");
  });

  it("uses TEST_LOG_LEVEL=error as the logger level", async () => {
    await loadSetupEnv(undefined, "error");

    expect(process.env.LOG_LEVEL).toBe("error");
  });

  it("still assigns the integration environment", async () => {
    await loadSetupEnv(undefined);

    expect(process.env.MULTI_ORG).toBe("false");
    expect(process.env.AUTH_PUBLIC_SIGNUP).toBe("false");
    expect(process.env.STORAGE_PROVIDER).toBe("s3");
  });
});

describe("the database of a worker process", () => {
  it.each([
    ["1", "postgresql://localhost:5432/shop_1_test?x=1"],
    ["2", "postgresql://localhost:5432/shop_2_test?x=1"],
    ["4", "postgresql://localhost:5432/shop_4_test?x=1"],
  ])("follows the process number %s", async (pool, url) => {
    await startWorker({
      pool,
      database: "postgresql://localhost:5432/shop_test?x=1",
    });

    expect(process.env.DATABASE_URL).toBe(url);
    expect(process.env.INTEGRATION_DATABASE_URL).toBe(url);
  });

  it("follows the process number when only DB_PORT is set", async () => {
    await startWorker({ pool: "3", dbPort: "5433" });

    const url = new URL(process.env.DATABASE_URL ?? "");
    expect(url.port).toBe("5433");
    expect(url.pathname).toBe("/gato_project_3_test");
    expect(process.env.INTEGRATION_DATABASE_URL).toBe(process.env.DATABASE_URL);
  });

  it("stays the same when the setup file runs again in the process", async () => {
    await startWorker({
      pool: "2",
      database: "postgresql://localhost:5432/shop_test",
    });
    await evaluateAgain();
    await evaluateAgain();

    expect(process.env.DATABASE_URL).toBe(
      "postgresql://localhost:5432/shop_2_test",
    );
    expect(process.env.INTEGRATION_DATABASE_URL).toBe(
      "postgresql://localhost:5432/shop_2_test",
    );
  });

  it("is numbered once for a project whose own name ends with the number", async () => {
    await startWorker({
      pool: "2",
      database: "postgresql://localhost:5432/shop_2_test",
    });
    await evaluateAgain();

    expect(process.env.DATABASE_URL).toBe(
      "postgresql://localhost:5432/shop_2_2_test",
    );
    expect(process.env.INTEGRATION_DATABASE_URL).toBe(
      "postgresql://localhost:5432/shop_2_2_test",
    );
  });

  it("comes from the first address when the process gets another number", async () => {
    await startWorker({
      pool: "2",
      database: "postgresql://localhost:5432/shop_test",
      redis: "redis://localhost:6379/0",
    });
    vi.stubEnv("VITEST_POOL_ID", "3");
    await evaluateAgain();

    expect(process.env.DATABASE_URL).toBe(
      "postgresql://localhost:5432/shop_3_test",
    );
    expect(process.env.INTEGRATION_DATABASE_URL).toBe(
      "postgresql://localhost:5432/shop_3_test",
    );
    expect(redisIndexOf(process.env.REDIS_URL)).toBe(2);
    expect(redisIndexOf(process.env.INTEGRATION_REDIS_URL)).toBe(2);
  });

  it("is refused when the name does not end with _test", async () => {
    vi.stubEnv("DATABASE_URL", "before");

    await expect(
      startWorker({
        pool: "2",
        database: "postgresql://localhost:5432/shop",
      }),
    ).rejects.toThrow(/must end with _test \(got: "shop"\)/);
    expect(process.env.DATABASE_URL).toBe("before");
  });
});

describe("the Redis database of a worker process", () => {
  it.each([
    ["1", "redis://localhost:6379/3", 3],
    ["2", "redis://localhost:6379/3", 4],
    ["4", "redis://localhost:6379/3", 6],
    ["2", "redis://localhost:6379", 1],
  ])("of process %s from %s is %i", async (pool, redis, index) => {
    await startWorker({ pool, redis });

    expect(redisIndexOf(process.env.REDIS_URL)).toBe(index);
    expect(redisIndexOf(process.env.INTEGRATION_REDIS_URL)).toBe(index);
    expect(new URL(process.env.REDIS_URL ?? "").host).toBe("localhost:6379");
  });

  it.each([
    ["1", 15],
    ["2", 14],
    ["4", 12],
  ])(
    "of process %s goes down from the last database to %i",
    async (pool, index) => {
      await startWorker({ pool, redis: "redis://localhost:6379/15" });
      await evaluateAgain();

      expect(redisIndexOf(process.env.REDIS_URL)).toBe(index);
      expect(redisIndexOf(process.env.INTEGRATION_REDIS_URL)).toBe(index);
    },
  );

  it.each([
    { workers: "2", redisDatabases: "16", base: 14, index: 15 },
    { workers: "3", redisDatabases: "16", base: 14, index: 13 },
    { workers: "4", redisDatabases: "32", base: 15, index: 16 },
    { workers: "4", redisDatabases: "4", base: 3, index: 2 },
  ])(
    "of process 2 of $workers from $base of $redisDatabases is $index",
    async ({ workers, redisDatabases, base, index }) => {
      await startWorker({
        pool: "2",
        redis: `redis://localhost:6379/${base}`,
        workers,
        redisDatabases,
      });

      expect(redisIndexOf(process.env.REDIS_URL)).toBe(index);
      expect(redisIndexOf(process.env.INTEGRATION_REDIS_URL)).toBe(index);
    },
  );

  it("is the one of the address when the config passed no numbers", async () => {
    vi.stubEnv("VITEST_POOL_ID", "1");
    vi.stubEnv("INTEGRATION_RUN_WORKERS", undefined);
    vi.stubEnv("INTEGRATION_RUN_REDIS_DATABASES", undefined);
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://localhost:6379/15");
    await evaluateAgain();

    expect(redisIndexOf(process.env.REDIS_URL)).toBe(15);
    expect(redisIndexOf(process.env.INTEGRATION_REDIS_URL)).toBe(15);
  });

  it("stays the same when the setup file runs again in the process", async () => {
    await startWorker({ pool: "2", redis: "redis://localhost:6379/3" });
    await evaluateAgain();
    await evaluateAgain();

    expect(process.env.REDIS_URL).toBe("redis://localhost:6379/4");
    expect(process.env.INTEGRATION_REDIS_URL).toBe("redis://localhost:6379/4");
  });

  it("does not turn on the Redis tests when INTEGRATION_REDIS_URL is not set", async () => {
    await startWorker({ pool: "2" });
    await evaluateAgain();

    expect(process.env.INTEGRATION_REDIS_URL).toBeUndefined();
    expect(process.env.REDIS_URL).toBe("redis://localhost:6379/1");
  });

  it("does not turn on the Redis tests when INTEGRATION_REDIS_URL is empty", async () => {
    await startWorker({ pool: "2", redis: "" });

    expect(process.env.INTEGRATION_REDIS_URL ?? "").toBe("");
  });
});
