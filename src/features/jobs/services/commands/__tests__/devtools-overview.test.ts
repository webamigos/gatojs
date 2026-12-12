// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  process.env.REDIS_URL = "redis://localhost:6379";
  process.env.JOBS_PREFIX = "devtools_overview_unit";
  return {
    session: {
      value: null as null | {
        user: { id: string; role: string };
        session: { activeOrganizationId: string | null };
      },
    },
    member: { value: null as null | { role: string } },
    getSession: vi.fn(),
    memberFindFirst: vi.fn(),
    organizationFindUnique: vi.fn(),
    organizationFindMany: vi.fn(),
    queueCounts: vi.fn(),
    listFailedJobs: vi.fn(),
    outboxCounters: vi.fn(),
    redisConstructor: vi.fn(),
    redisScan: vi.fn(),
    redisMget: vi.fn(),
    otherPrismaAccess: { value: false },
  };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/shared/lib/prisma", () => {
  const known: Record<string, unknown> = {
    member: { findFirst: mocks.memberFindFirst },
    organization: {
      findUnique: mocks.organizationFindUnique,
      findMany: mocks.organizationFindMany,
    },
  };
  return {
    prisma: new Proxy(known, {
      get(target, key: string) {
        if (key in target) {
          return target[key];
        }
        mocks.otherPrismaAccess.value = true;
        throw new Error(`unexpected prisma access: ${key}`);
      },
    }),
  };
});
vi.mock("ioredis", () => ({
  Redis: function Redis(...args: unknown[]) {
    mocks.redisConstructor(...args);
    return {
      on: vi.fn(),
      disconnect: vi.fn(),
      scan: mocks.redisScan,
      mget: mocks.redisMget,
    };
  },
}));
vi.mock("../../../runtime/admin-queue", () => ({
  queueCounts: (...args: unknown[]) => mocks.queueCounts(...args),
  listFailedJobs: (...args: unknown[]) => mocks.listFailedJobs(...args),
  retryFailedJob: vi.fn(),
}));
vi.mock("../../../outbox/stats", () => ({
  readOutboxCounters: (...args: unknown[]) => mocks.outboxCounters(...args),
}));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob: vi.fn() }));
vi.mock(
  "@/server-registry.generated",
  async () => (await import("./registry-fixture")).fixtureRegistry,
);

import { devtoolsJobsOverview } from "../devtools-overview";

const NOW = new Date("2026-12-12T10:00:00.000Z");

const SERVICE_MODE_ERROR = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "core.service-mode-confirmation-required",
};

const COUNTS = {
  "jobs.fixture-system": {
    waiting: 3,
    active: 1,
    delayed: 4,
    failed: 2,
    completed: 9,
  },
  "jobs.fixture-org": {
    waiting: 0,
    active: 0,
    delayed: 0,
    failed: 0,
    completed: 0,
  },
};

function signInAs(
  userRole: string,
  orgRole: string | null,
  organizationId = "org-1",
): void {
  mocks.session.value = {
    user: { id: "user-1", role: userRole },
    session: { activeOrganizationId: organizationId },
  };
  mocks.member.value = orgRole === null ? null : { role: orgRole };
}

function ioCalls(): number {
  return (
    mocks.queueCounts.mock.calls.length +
    mocks.listFailedJobs.mock.calls.length +
    mocks.redisConstructor.mock.calls.length +
    mocks.redisScan.mock.calls.length +
    mocks.outboxCounters.mock.calls.length +
    mocks.organizationFindMany.mock.calls.length
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.session.value = null;
  mocks.member.value = null;
  mocks.otherPrismaAccess.value = false;
  mocks.getSession.mockImplementation(async () => mocks.session.value);
  mocks.memberFindFirst.mockImplementation(async () =>
    mocks.member.value === null
      ? null
      : { role: mocks.member.value.role, organization: { timezone: null } },
  );
  mocks.organizationFindUnique.mockResolvedValue({ timezone: null });
  mocks.organizationFindMany.mockResolvedValue([]);
  mocks.queueCounts.mockResolvedValue(COUNTS);
  mocks.listFailedJobs.mockResolvedValue([
    {
      job: "jobs.fixture-system",
      jobId: "failed-1",
      attemptsMade: 3,
      finishedOn: NOW.getTime(),
      failedReason: "leaky-failure-reason",
      organizationId: null,
    },
  ]);
  mocks.outboxCounters.mockResolvedValue({
    pendingCount: 0,
    oldestPendingCreatedAt: null,
    failingDispatchCount: 0,
    unknownJobCount: 0,
  });
  mocks.redisScan.mockResolvedValue([
    "0",
    ["devtools_overview_unit:workers:worker-1"],
  ]);
  mocks.redisMget.mockResolvedValue([String(NOW.getTime())]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("devtoolsJobsOverview access", () => {
  it("is not found for an organization member who is not a global admin", async () => {
    signInAs("user", "member");

    await expect(devtoolsJobsOverview()).rejects.toThrow("NEXT_NOT_FOUND");

    expect(ioCalls()).toBe(0);
    expect(mocks.otherPrismaAccess.value).toBe(false);
  });

  it("is not found for an organization owner who is not a global admin", async () => {
    signInAs("user", "owner");

    await expect(devtoolsJobsOverview()).rejects.toThrow("NEXT_NOT_FOUND");

    expect(ioCalls()).toBe(0);
  });

  it("redirects to sign-in without a session and reads no queue", async () => {
    await expect(devtoolsJobsOverview()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/sign-in"),
    });

    expect(ioCalls()).toBe(0);
  });

  it("redirects to no-organization when the session has no active organization", async () => {
    mocks.session.value = {
      user: { id: "user-1", role: "admin" },
      session: { activeOrganizationId: null },
    };

    await expect(devtoolsJobsOverview()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/no-organization"),
    });

    expect(ioCalls()).toBe(0);
  });
});

describe("devtoolsJobsOverview result", () => {
  it("returns the queue counts and the live workers to a global admin", async () => {
    signInAs("admin", "owner");

    const result = await devtoolsJobsOverview();

    expect(result).toMatchObject({
      success: true,
      data: {
        counts: COUNTS,
        workers: {
          live: [{ id: "worker-1", lastBeatAt: 1_797_069_600_000 }],
          noWorkerRunning: false,
        },
      },
    });
  });

  it("returns nothing but counts and workers: no failed jobs, schedules or outbox", async () => {
    signInAs("admin", "owner");

    const result = await devtoolsJobsOverview();

    const data = (result as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("failedJobs");
    expect(data).not.toHaveProperty("schedules");
    expect(data).not.toHaveProperty("organizationSchedules");
    expect(data).not.toHaveProperty("outbox");
    expect(JSON.stringify(result)).not.toContain("leaky-failure-reason");
    expect(JSON.stringify(result)).not.toContain("failed-1");
  });

  it("passes a confirmation naming the active organization", async () => {
    signInAs("admin", "owner");

    const result = await devtoolsJobsOverview({
      serviceModeConfirmed: true,
      organizationId: "org-1",
    });

    expect(result).toMatchObject({
      success: true,
      data: { counts: COUNTS },
    });
  });

  it("reports empty counts and no running worker when Redis is unreachable", async () => {
    signInAs("admin", "owner");
    mocks.queueCounts.mockRejectedValue(new Error("ECONNREFUSED"));

    const result = await devtoolsJobsOverview();

    expect(result).toMatchObject({
      success: true,
      data: { counts: {}, workers: { live: [], noWorkerRunning: true } },
    });
  });

  it("returns a failure instead of throwing when a dependency fails after the guards", async () => {
    signInAs("admin", "owner");
    mocks.outboxCounters.mockRejectedValue(new Error("connection lost"));

    const result = await devtoolsJobsOverview();

    expect(result).toStrictEqual({
      success: false,
      code: "jobs.devtools-overview-failed",
      error: "jobs.devtools-overview-failed",
    });
  });
});

describe("devtoolsJobsOverview service mode", () => {
  it("refuses a superadmin in service mode without a confirmation, before any Redis or Prisma read", async () => {
    signInAs("superadmin", null);

    const result = await devtoolsJobsOverview();

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expect(ioCalls()).toBe(0);
    expect(mocks.otherPrismaAccess.value).toBe(false);
  });

  it("refuses a superadmin in service mode with a confirmation for another organization", async () => {
    signInAs("superadmin", null);

    const result = await devtoolsJobsOverview({
      serviceModeConfirmed: true,
      organizationId: "org-2",
    });

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expect(ioCalls()).toBe(0);
  });

  it("returns the counts to a superadmin in service mode who confirmed the active organization", async () => {
    signInAs("superadmin", null);

    const result = await devtoolsJobsOverview({
      serviceModeConfirmed: true,
      organizationId: "org-1",
    });

    expect(result).toMatchObject({
      success: true,
      data: { counts: COUNTS },
    });
  });

  it("refuses an admin whose confirmation names another organization (stale tab)", async () => {
    signInAs("admin", "owner");

    const result = await devtoolsJobsOverview({
      serviceModeConfirmed: true,
      organizationId: "org-2",
    });

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expect(ioCalls()).toBe(0);
  });

  it.each([
    ["a string", "yes"],
    ["null", null],
    [
      "a flag that is not true",
      { serviceModeConfirmed: "true", organizationId: "org-1" },
    ],
    ["a missing organization", { serviceModeConfirmed: true }],
  ])(
    "refuses service mode with %s as the confirmation",
    async (_name, confirmation) => {
      signInAs("superadmin", null);

      const result = await devtoolsJobsOverview(confirmation);

      expect(result).toEqual(SERVICE_MODE_ERROR);
      expect(ioCalls()).toBe(0);
    },
  );
});
