// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireModuleAccess,
  mockQueueCounts,
  mockListFailedJobs,
  mockRedisConstructor,
  state,
} = vi.hoisted(() => {
  process.env.REDIS_URL = "redis://localhost:6379";
  return {
    mockRequireModuleAccess: vi.fn(),
    mockQueueCounts: vi.fn(),
    mockListFailedJobs: vi.fn(),
    mockRedisConstructor: vi.fn(),
    state: { prismaTouched: false },
  };
});

class NotFound extends Error {
  digest = "NEXT_HTTP_ERROR_FALLBACK;404";
}

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: (key: string) => mockRequireModuleAccess(key),
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: new Proxy(
    {},
    {
      get() {
        state.prismaTouched = true;
        throw new Error("prisma must not be touched");
      },
    },
  ),
}));
vi.mock("ioredis", () => ({
  Redis: function Redis(...args: unknown[]) {
    mockRedisConstructor(...args);
    return {};
  },
}));
vi.mock("../../../runtime/admin-queue", () => ({
  queueCounts: (...args: unknown[]) => mockQueueCounts(...args),
  listFailedJobs: (...args: unknown[]) => mockListFailedJobs(...args),
  retryFailedJob: vi.fn(),
}));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob: vi.fn() }));
vi.mock(
  "@/server-registry.generated",
  async () =>
    (await import("../../commands/__tests__/registry-fixture")).fixtureRegistry,
);

import { getJobsOverviewQuery } from "../jobs-overview-query";

beforeEach(() => {
  state.prismaTouched = false;
  mockRequireModuleAccess.mockReset();
  mockQueueCounts.mockReset();
  mockListFailedJobs.mockReset();
  mockRedisConstructor.mockReset();
});

describe("getJobsOverviewQuery guard", () => {
  it("asks for access to the jobs module", async () => {
    mockRequireModuleAccess.mockRejectedValue(new NotFound());

    await expect(getJobsOverviewQuery()).rejects.toBeInstanceOf(NotFound);

    expect(mockRequireModuleAccess).toHaveBeenCalledTimes(1);
    expect(mockRequireModuleAccess).toHaveBeenCalledWith("jobs");
  });

  it("rejects without any Redis, queue or Prisma access when the guard refuses", async () => {
    mockRequireModuleAccess.mockRejectedValue(new NotFound());

    await expect(getJobsOverviewQuery()).rejects.toBeInstanceOf(NotFound);

    expect(mockQueueCounts).not.toHaveBeenCalled();
    expect(mockListFailedJobs).not.toHaveBeenCalled();
    expect(mockRedisConstructor).not.toHaveBeenCalled();
    expect(state.prismaTouched).toBe(false);
  });

  it("propagates a redirect from a caller without a session without any I/O", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
    mockRequireModuleAccess.mockRejectedValue(redirect);

    await expect(getJobsOverviewQuery()).rejects.toBe(redirect);

    expect(mockQueueCounts).not.toHaveBeenCalled();
    expect(mockRedisConstructor).not.toHaveBeenCalled();
    expect(state.prismaTouched).toBe(false);
  });
});
