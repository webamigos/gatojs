// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const POOL_ENV_MODULE: string = "../pool-env";

const original = {
  pool: process.env.DATABASE_POOL_MAX,
  jobs: process.env.JOBS_DB_POOL_MAX,
};

function restore(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

beforeEach(() => {
  vi.resetModules();
  delete process.env.DATABASE_POOL_MAX;
});

afterEach(() => {
  restore("DATABASE_POOL_MAX", original.pool);
  restore("JOBS_DB_POOL_MAX", original.jobs);
});

describe("pool-env", () => {
  it("copies a trimmed JOBS_DB_POOL_MAX into DATABASE_POOL_MAX", async () => {
    process.env.JOBS_DB_POOL_MAX = "  8 ";

    await import(POOL_ENV_MODULE);

    expect(process.env.DATABASE_POOL_MAX).toBe("8");
  });

  it.each([[undefined], [""], ["   "]])(
    "defaults DATABASE_POOL_MAX to 10 when JOBS_DB_POOL_MAX is %j",
    async (value) => {
      restore("JOBS_DB_POOL_MAX", value);

      await import(POOL_ENV_MODULE);

      expect(process.env.DATABASE_POOL_MAX).toBe("10");
    },
  );
});
