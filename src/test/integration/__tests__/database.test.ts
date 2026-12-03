// @vitest-environment node
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "../database";

vi.mock("node:child_process", () => ({ execFileSync: vi.fn() }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { $executeRawUnsafe: vi.fn(async () => 0) },
}));

vi.mock("@/shared/config/project", () => ({
  project: { slug: "fixture-app" },
}));

const TEST_DATABASE = "postgresql://u:p@localhost:5432/app_test";

function truncations(): number {
  return vi.mocked(prisma.$executeRawUnsafe).mock.calls.length;
}

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", TEST_DATABASE);
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resetDatabase: TARGET_ENV guard", () => {
  it("refuses app_test with TARGET_ENV=local and truncates nothing", async () => {
    vi.stubEnv("TARGET_ENV", "local");

    await expect(resetDatabase()).rejects.toThrow(
      new Error(
        'Integration tests wipe the database, so TARGET_ENV must be test or ci (got: "local")',
      ),
    );
    expect(truncations()).toBe(0);
  });

  it.each(["e2e", "staging", "production"])(
    "refuses app_test with TARGET_ENV=%s and truncates nothing",
    async (targetEnv) => {
      vi.stubEnv("TARGET_ENV", targetEnv);

      await expect(resetDatabase()).rejects.toThrow(
        new Error(
          `Integration tests wipe the database, so TARGET_ENV must be test or ci (got: "${targetEnv}")`,
        ),
      );
      expect(truncations()).toBe(0);
    },
  );

  it("refuses when TARGET_ENV is unset and NODE_ENV=production derives production", async () => {
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("NODE_ENV", "production");

    await expect(resetDatabase()).rejects.toThrow(
      new Error(
        'Integration tests wipe the database, so TARGET_ENV must be test or ci (got: "production")',
      ),
    );
    expect(truncations()).toBe(0);
  });

  it.each(["test", "ci", " CI "])(
    "truncates app_test once with TARGET_ENV=%j",
    async (targetEnv) => {
      vi.stubEnv("TARGET_ENV", targetEnv);

      await resetDatabase();

      expect(truncations()).toBe(1);
    },
  );

  it("truncates app_test when TARGET_ENV is unset and NODE_ENV=test derives test", async () => {
    vi.stubEnv("TARGET_ENV", undefined);

    await resetDatabase();

    expect(truncations()).toBe(1);
  });

  it("still refuses a database without the _test suffix with TARGET_ENV=test", async () => {
    vi.stubEnv("TARGET_ENV", "test");
    vi.stubEnv("DATABASE_URL", "postgresql://u:p@localhost:5432/app");

    await expect(resetDatabase()).rejects.toThrow(
      new Error(
        'Integration tests wipe the database, so its name must end with _test (got: "app")',
      ),
    );
    expect(truncations()).toBe(0);
  });
});

describe("resetDatabase: job queues", () => {
  it("purges the fixture-app_test job prefix once per module load and never forces", async () => {
    vi.resetModules();
    vi.mocked(execFileSync).mockClear();
    vi.stubEnv("TARGET_ENV", "test");
    const fresh = await import("../database");

    await fresh.resetDatabase();
    await fresh.resetDatabase();

    expect(vi.mocked(execFileSync).mock.calls).toEqual([
      [
        "npm",
        ["run", "--if-present", "jobs:purge", "--", "--yes"],
        expect.objectContaining({
          env: expect.objectContaining({ JOBS_PREFIX: "fixture-app_test" }),
        }),
      ],
    ]);
  });
});
