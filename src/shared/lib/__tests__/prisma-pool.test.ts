// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  PrismaClient: vi.fn(),
  PrismaPg: vi.fn(),
}));

vi.mock("@/generated/prisma/client", () => ({
  PrismaClient: mocks.PrismaClient,
}));
vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: mocks.PrismaPg }));
vi.mock("@/shared/lib/archive/archive-extension", () => ({
  archiveExtension: {},
}));
vi.mock("@/shared/lib/tenant-scope/tenant-scope-extension", () => ({
  tenantScopeExtension: {},
  authTenantScopeExtension: {},
}));
vi.mock("@/shared/lib/auth/user-profile-prisma-extension", () => ({
  userProfileExtension: {},
}));

const DATABASE_URL = "postgresql://localhost:5432/pool_options_test";

const globalHolder = globalThis as unknown as {
  prisma?: unknown;
  authPrisma?: unknown;
};

function forgetCachedClients() {
  delete globalHolder.prisma;
  delete globalHolder.authPrisma;
}

async function recordedPoolOptions(poolMax: string | undefined) {
  vi.stubEnv("DATABASE_POOL_MAX", poolMax);
  await import("../prisma");
  expect(mocks.PrismaPg).toHaveBeenCalledTimes(1);
  return mocks.PrismaPg.mock.calls[0]![0] as unknown;
}

beforeEach(() => {
  forgetCachedClients();
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DATABASE_URL", DATABASE_URL);
  mocks.PrismaPg.mockReset().mockImplementation(function () {
    return {};
  });
  mocks.PrismaClient.mockReset().mockImplementation(function () {
    return { $extends: vi.fn().mockReturnThis() };
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  forgetCachedClients();
});

describe("database pool options", () => {
  it.each([
    ["is not set", undefined, 10],
    ["is empty", "", 10],
    ["is not a number", "abc", 10],
    ["is zero", "0", 10],
    ["is negative", "-3", 10],
    ["is the smallest valid size", "1", 1],
    ["is above the default", "25", 25],
  ])(
    "sets the right pool size when DATABASE_POOL_MAX %s",
    async (_case, poolMax, max) => {
      expect(await recordedPoolOptions(poolMax)).toHaveProperty("max", max);
    },
  );

  it("passes the database address, the pool size and the timeouts to the adapter", async () => {
    expect(await recordedPoolOptions(undefined)).toStrictEqual({
      connectionString: "postgresql://localhost:5432/pool_options_test",
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      statement_timeout: 30000,
    });
  });
});
