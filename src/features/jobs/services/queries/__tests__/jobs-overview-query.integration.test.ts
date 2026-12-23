import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Prisma } from "@/generated/prisma/client";

const { mockGetOrgContext, prefix, configState } = vi.hoisted(() => {
  const jobsPrefix = `jobs_overview_${Math.random().toString(36).slice(2, 10)}_test`;
  process.env.JOBS_PREFIX = jobsPrefix;
  return {
    mockGetOrgContext: vi.fn(),
    prefix: jobsPrefix,
    configState: { override: undefined as Record<string, unknown> | undefined },
  };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/server-registry.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/server-registry.generated")>();
  const fixture = await import("./overview-registry-fixture");
  const ownEntries = <T extends { module: string }>(entries: readonly T[]) =>
    entries.filter(({ module }) => module === "jobs");
  const mocked = {
    ...original,
    moduleJobs: [...ownEntries(original.moduleJobs), fixture.fixtureJobsEntry],
    moduleSchedules: [
      ...ownEntries(original.moduleSchedules),
      fixture.fixtureSchedulesEntry,
    ],
    moduleSubscribers: ownEntries(original.moduleSubscribers),
  };
  Object.defineProperty(mocked, "gatoConfig", {
    enumerable: true,
    get: () => configState.override ?? {},
  });
  return mocked;
});

import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import type { JobEnvelope } from "@/shared/lib/jobs";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { getJobsOverviewQuery } from "../jobs-overview-query";
import { testId } from "@/test/ids";

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const NOW = new Date("2026-12-04T08:30:00.000Z");
const PRUNE = "jobs.outbox-prune";

const ADMIN = {
  userId: testId("admin-1"),
  organizationId: testId("org-1"),
  orgRole: "owner",
  userRole: "admin",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

function envelope(
  organizationId: string | null,
  payload: Record<string, unknown> = {},
): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload,
  };
}

function outboxEnvelope(): Prisma.InputJsonObject {
  return {
    v: 1,
    organizationId: null,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: {},
  };
}

async function createOrg(
  name: string,
  timezone: string | null,
): Promise<{ id: string }> {
  const owner = await createUser({
    email: `${name.toLowerCase().replaceAll(" ", "-")}@example.test`,
  });
  const organization = await createOrganization({
    name,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  await prisma.organization.update({
    where: { id: organization.id },
    data: { timezone },
  });
  return organization;
}

async function createPendingRow(input: {
  job?: string;
  attempts?: number;
  createdSecondsAgo: number;
}): Promise<void> {
  const createdAt = new Date(NOW.getTime() - input.createdSecondsAgo * 1000);
  await withoutTenantScope("test: outbox fixture", () =>
    prisma.jobOutbox.create({
      data: {
        organizationId: null,
        job: input.job ?? PRUNE,
        envelope: outboxEnvelope(),
        createdAt,
        availableAt: createdAt,
        dispatchAttempts: input.attempts ?? 0,
      },
    }),
  );
}

describe.skipIf(!redisUrl)(
  "getJobsOverviewQuery on real Postgres and Redis",
  () => {
    let client: Redis;
    let queues: Queue[];
    let workers: Worker[];

    async function failJob(
      jobId: string,
      data: JobEnvelope,
      reason: string,
      times: number,
    ): Promise<void> {
      const queue = new Queue(PRUNE, { connection: client, prefix });
      queues.push(queue);
      const worker = new Worker(PRUNE, async () => undefined, {
        connection: client,
        prefix,
        autorun: false,
      });
      workers.push(worker);
      await queue.add("job", data, { jobId });
      for (let attempt = 0; attempt < times; attempt += 1) {
        const token = `token-${randomUUID()}`;
        const job = await worker.getNextJob(token);
        await job?.moveToFailed(new Error(reason), token, false);
        if (attempt < times - 1) {
          await job?.retry("failed");
        }
      }
    }

    beforeEach(async () => {
      configState.override = undefined;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
      client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
      queues = [];
      workers = [];
      mockGetOrgContext.mockReset();
      mockGetOrgContext.mockResolvedValue(ADMIN);
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      await resetDatabase();
    });

    afterEach(async () => {
      vi.useRealTimers();
      await Promise.all(workers.map((worker) => worker.close(true)));
      await Promise.all(queues.map((queue) => queue.close()));
      const keys = await client.keys(`${prefix}:*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
      await client.quit();
    });

    afterAll(async () => {
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      await prisma.$disconnect();
    });

    it("returns a failed job with the organization name, attempts, a 500 character reason and no payload or token", async () => {
      const acme = await createOrg("Acme", "UTC");
      await failJob(
        "f-1",
        envelope(acme.id, { token: "secret" }),
        "r".repeat(2000),
        3,
      );

      const overview = await getJobsOverviewQuery();

      expect(overview.failedJobs).toEqual([
        {
          job: PRUNE,
          jobId: "f-1",
          organizationName: "Acme",
          attempts: 3,
          failedAt: expect.stringMatching(/^2026-12-04T08:30:00/),
          failedReason: "r".repeat(500),
        },
      ]);
      expect(JSON.stringify(overview)).not.toContain("secret");
      expect(JSON.stringify(overview)).not.toContain("r".repeat(501));
    });

    it("gives a null organization name for a failed system job", async () => {
      await failJob("f-sys", envelope(null), "boom", 1);

      const overview = await getJobsOverviewQuery();

      expect(overview.failedJobs).toHaveLength(1);
      expect(overview.failedJobs[0]).toMatchObject({
        jobId: "f-sys",
        organizationName: null,
        failedReason: "boom",
      });
    });

    it("fills queue counts for every registered job, zero where a queue is empty", async () => {
      const queue = new Queue(PRUNE, { connection: client, prefix });
      queues.push(queue);
      await queue.add("job", envelope(null), { jobId: "w-1" });
      await failJob("f-1", envelope(null), "boom", 1);

      const overview = await getJobsOverviewQuery();

      expect(overview.redis).toBe("ok");
      expect(overview.counts[PRUNE]).toEqual({
        waiting: 1,
        active: 0,
        delayed: 0,
        failed: 1,
        completed: 0,
      });
      expect(overview.counts["jobs.purge-organization"]).toEqual({
        waiting: 0,
        active: 0,
        delayed: 0,
        failed: 0,
        completed: 0,
      });
    });

    it("fills platform-wide outbox stats", async () => {
      await createPendingRow({ createdSecondsAgo: 90 });
      await createPendingRow({ createdSecondsAgo: 10, attempts: 10 });
      await createPendingRow({
        createdSecondsAgo: 5,
        job: "ghost.removed-job",
      });

      const overview = await getJobsOverviewQuery();

      expect(overview.outbox).toEqual({
        pendingCount: 3,
        oldestPendingSeconds: 90,
        failingDispatchCount: 1,
        unknownJobCount: 1,
      });
    });

    it("lists schedules with cron, zone, enabled flag and the next run in the zone and in UTC", async () => {
      const overview = await getJobsOverviewQuery();

      const daily = overview.schedules.find(
        ({ id }) => id === "jobs.outbox-prune-daily",
      );
      const tokyo = overview.schedules.find(
        ({ id }) => id === "jobs.fixture-tokyo",
      );
      expect(daily).toMatchObject({
        job: PRUNE,
        cron: "15 4 * * *",
        timezone: "UTC",
        enabled: true,
      });
      expect(daily?.nextRunLocal).toMatch(/2026-12-05.*04:15/);
      expect(daily?.nextRunUtc).toMatch(/2026-12-05.*04:15/);
      expect(tokyo).toMatchObject({
        job: PRUNE,
        cron: "0 9 * * *",
        timezone: "Asia/Tokyo",
        enabled: true,
      });
      expect(tokyo?.nextRunLocal).toMatch(/2026-12-05.*09:00/);
      expect(tokyo?.nextRunUtc).toMatch(/2026-12-05.*00:00/);
    });

    it("lists a disabled schedule as disabled", async () => {
      const overview = await getJobsOverviewQuery();

      expect(
        overview.schedules.find(({ id }) => id === "jobs.fixture-off"),
      ).toMatchObject({ enabled: false, cron: "30 2 * * *" });
    });

    it("keeps organization schedules out of the app-wide list", async () => {
      const overview = await getJobsOverviewQuery();

      expect(overview.schedules.map(({ id }) => id)).not.toContain(
        "jobs.fixture-org-report-daily",
      );
    });

    it("counts the organizations due in the next hour for an organization schedule", async () => {
      await createOrg("Acme", "UTC");
      await createOrg("Beta", null);
      await createOrg("Tokyo Co", "Asia/Tokyo");
      await createOrg("Warsaw Co", "Europe/Warsaw");

      const overview = await getJobsOverviewQuery();

      expect(overview.organizationSchedules).toEqual([
        {
          id: "jobs.fixture-org-report-daily",
          job: "jobs.fixture-org-report",
          cron: "0 9 * * *",
          dueNextHourCount: 2,
        },
      ]);
    });

    it("reports workers as running when a fresh heartbeat exists", async () => {
      await client.set(`${prefix}:workers:w-1`, String(NOW.getTime()));

      const overview = await getJobsOverviewQuery();

      expect(overview.workers).toEqual({
        live: [{ id: "w-1", lastBeatAt: NOW.getTime() }],
        noWorkerRunning: false,
      });
    });

    it("reports no worker running when there is no heartbeat key", async () => {
      const overview = await getJobsOverviewQuery();

      expect(overview.workers).toEqual({ live: [], noWorkerRunning: true });
    });

    it("reports no worker running when the only heartbeat is 61 seconds old", async () => {
      await client.set(`${prefix}:workers:w-1`, String(NOW.getTime() - 61_000));

      const overview = await getJobsOverviewQuery();

      expect(overview.workers).toEqual({ live: [], noWorkerRunning: true });
    });

    it("gives each failed job its own organization's name and never names an organization without failures", async () => {
      const acme = await createOrg("Acme", "UTC");
      const globex = await createOrg("Globex", "UTC");
      await createOrg("Initech", "UTC");
      await failJob("f-acme", envelope(acme.id), "acme broke", 1);
      await failJob("f-globex", envelope(globex.id), "globex broke", 1);

      const overview = await getJobsOverviewQuery();

      const nameByJobId = Object.fromEntries(
        overview.failedJobs.map((entry) => [
          entry.jobId,
          entry.organizationName,
        ]),
      );
      expect(nameByJobId).toEqual({ "f-acme": "Acme", "f-globex": "Globex" });
      expect(JSON.stringify(overview)).not.toContain("Initech");
    });

    it("loads only the names of the organizations with failed jobs", async () => {
      const acme = await createOrg("Acme", "UTC");
      await createOrg("Initech", "UTC");
      await failJob("f-acme", envelope(acme.id), "acme broke", 1);
      const read = vi.spyOn(prisma.organization, "findMany");

      try {
        await getJobsOverviewQuery();

        const loaded = await Promise.all(
          read.mock.results.map(({ value }) => value),
        );
        expect(loaded).toContainEqual([{ id: acme.id, name: "Acme" }]);
        expect(JSON.stringify(loaded)).not.toContain("Initech");
      } finally {
        read.mockRestore();
      }
    });

    it("inside the request scope of the admin's organization names the organization of another one's failed job", async () => {
      const acme = await createOrg("Acme", "UTC");
      const globex = await createOrg("Globex", "UTC");
      await failJob("f-globex", envelope(globex.id), "globex broke", 1);

      const overview = await runInRequestOrganization(
        { organizationId: acme.id },
        () => getJobsOverviewQuery(),
      );

      expect(
        overview.failedJobs.map(({ jobId, organizationName }) => ({
          jobId,
          organizationName,
        })),
      ).toEqual([{ jobId: "f-globex", organizationName: "Globex" }]);
    });

    it("resolves a failed job of a deleted organization to a null name", async () => {
      await failJob(
        "f-gone",
        envelope(testId("org-that-does-not-exist")),
        "boom",
        1,
      );

      const overview = await getJobsOverviewQuery();

      expect(overview.failedJobs).toHaveLength(1);
      expect(overview.failedJobs[0]?.organizationName).toBeNull();
    });

    it("gives literal next runs in the zone and in UTC for enabled schedules", async () => {
      const overview = await getJobsOverviewQuery();

      expect(
        overview.schedules.find(({ id }) => id === "jobs.outbox-prune-daily"),
      ).toMatchObject({
        nextRunLocal: "2026-12-05 04:15:00",
        nextRunUtc: "2026-12-05T04:15:00.000Z",
      });
      expect(
        overview.schedules.find(({ id }) => id === "jobs.fixture-tokyo"),
      ).toMatchObject({
        nextRunLocal: "2026-12-05 09:00:00",
        nextRunUtc: "2026-12-05T00:00:00.000Z",
      });
    });

    it("gives null next runs for a disabled schedule", async () => {
      const overview = await getJobsOverviewQuery();

      expect(
        overview.schedules.find(({ id }) => id === "jobs.fixture-off"),
      ).toEqual({
        id: "jobs.fixture-off",
        job: PRUNE,
        cron: "30 2 * * *",
        timezone: "UTC",
        enabled: false,
        nextRunLocal: null,
        nextRunUtc: null,
      });
    });

    it("gives null next runs for a schedule disabled through the config", async () => {
      configState.override = {
        modules: {
          jobs: {
            schedules: { "jobs.fixture-tokyo": { enabled: false } },
          },
        },
      };

      const overview = await getJobsOverviewQuery();

      expect(
        overview.schedules.find(({ id }) => id === "jobs.fixture-tokyo"),
      ).toMatchObject({
        enabled: false,
        nextRunLocal: null,
        nextRunUtc: null,
      });
    });

    it("returns no organization schedules when none is effective", async () => {
      await createOrg("Acme", "UTC");
      configState.override = {
        modules: {
          jobs: {
            schedules: { "jobs.fixture-org-report-daily": { enabled: false } },
          },
        },
      };

      const overview = await getJobsOverviewQuery();

      expect(overview.organizationSchedules).toEqual([]);
    });

    it("counts only the organizations whose next run is within the hour, with the app timezone for a null one", async () => {
      await createOrg("Warsaw Co", "Europe/Warsaw");
      await createOrg("Tokyo Co", "Asia/Tokyo");
      await createOrg("Default Co", null);
      vi.setSystemTime(new Date("2026-12-04T07:30:00.000Z"));
      configState.override = { timezone: "Europe/Warsaw" };

      const warsawDefault = await getJobsOverviewQuery();
      configState.override = undefined;
      const utcDefault = await getJobsOverviewQuery();

      expect(warsawDefault.organizationSchedules[0]?.dueNextHourCount).toBe(2);
      expect(utcDefault.organizationSchedules[0]?.dueNextHourCount).toBe(1);
    });

    it("counts an organization due exactly 60 minutes from now", async () => {
      await createOrg("Utc Co", "UTC");
      vi.setSystemTime(new Date("2026-12-04T08:00:00.000Z"));

      const overview = await getJobsOverviewQuery();

      expect(overview.organizationSchedules[0]?.dueNextHourCount).toBe(1);
    });

    it("does not count an organization due 60 minutes and 1 second from now", async () => {
      await createOrg("Utc Co", "UTC");
      vi.setSystemTime(new Date("2026-12-04T07:59:59.000Z"));

      const overview = await getJobsOverviewQuery();

      expect(overview.organizationSchedules[0]?.dueNextHourCount).toBe(0);
    });

    it("uses the app timezone only for an organization without its own", async () => {
      await createOrg("Default Co", null);
      vi.setSystemTime(new Date("2026-12-04T23:30:00.000Z"));
      configState.override = { timezone: "Asia/Tokyo" };

      const tokyoDefault = await getJobsOverviewQuery();
      configState.override = undefined;
      const utcDefault = await getJobsOverviewQuery();

      expect(tokyoDefault.organizationSchedules[0]?.dueNextHourCount).toBe(1);
      expect(utcDefault.organizationSchedules[0]?.dueNextHourCount).toBe(0);
    });

    it("limits the failed list to 50 entries", async () => {
      const queue = new Queue(PRUNE, { connection: client, prefix });
      queues.push(queue);
      const worker = new Worker(PRUNE, async () => undefined, {
        connection: client,
        prefix,
        autorun: false,
      });
      workers.push(worker);
      for (let index = 0; index < 55; index += 1) {
        await queue.add("job", envelope(null), { jobId: `f-${index}` });
        const token = `token-${randomUUID()}`;
        const job = await worker.getNextJob(token);
        await job?.moveToFailed(new Error("boom"), token, false);
      }

      const overview = await getJobsOverviewQuery();

      expect(overview.failedJobs).toHaveLength(50);
    });

    it("still resolves with the Postgres parts when Redis is unreachable", async () => {
      await createPendingRow({ createdSecondsAgo: 120 });
      await createPendingRow({ createdSecondsAgo: 30 });
      const previous = process.env.REDIS_URL;
      process.env.REDIS_URL = "redis://127.0.0.1:1";
      vi.resetModules();

      try {
        const fresh = await import("../jobs-overview-query");
        const overview = await fresh.getJobsOverviewQuery();

        expect(overview.redis).toBe("unreachable");
        expect(overview.counts).toEqual({});
        expect(overview.failedJobs).toEqual([]);
        expect(overview.workers).toEqual({ live: [], noWorkerRunning: true });
        expect(overview.outbox.pendingCount).toBe(2);
        expect(overview.outbox.oldestPendingSeconds).toBe(120);
        expect(overview.schedules.length).toBeGreaterThan(0);
      } finally {
        process.env.REDIS_URL = previous;
      }
    }, 30_000);
  },
);

describe("getJobsOverviewQuery denied callers", () => {
  beforeEach(() => {
    mockGetOrgContext.mockReset();
  });

  it.each([
    ["a member", { orgRole: "member", userRole: "user" }],
    [
      "an organization owner without a global role",
      { orgRole: "owner", userRole: "user" },
    ],
  ])("rejects %s", async (_label, roles) => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN,
      userId: testId("m-1"),
      ...roles,
    });

    await expect(getJobsOverviewQuery()).rejects.toMatchObject({
      digest: expect.stringMatching(/404|NOT_FOUND/),
    });
  });

  it("rejects a caller without a session", async () => {
    mockGetOrgContext.mockRejectedValue(
      Object.assign(new Error("NEXT_REDIRECT"), {
        digest: "NEXT_REDIRECT;replace;/sign-in;307;",
      }),
    );

    await expect(getJobsOverviewQuery()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  });
});
