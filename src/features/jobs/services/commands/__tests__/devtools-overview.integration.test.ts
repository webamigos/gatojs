import { Queue } from "bullmq";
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

const { mockGetOrgContext, prefix } = vi.hoisted(() => {
  const jobsPrefix = `devtools_overview_${Math.random().toString(36).slice(2, 10)}_test`;
  process.env.JOBS_PREFIX = jobsPrefix;
  return { mockGetOrgContext: vi.fn(), prefix: jobsPrefix };
});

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

import type { JobEnvelope } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { getJobsOverviewQuery } from "../../queries/jobs-overview-query";
import { devtoolsJobsOverview } from "../devtools-overview";

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const PRUNE = "jobs.outbox-prune";
const PURGE = "jobs.purge-organization";

const ADMIN = {
  userId: "admin-1",
  organizationId: "org-1",
  orgRole: "owner",
  userRole: "admin",
  serviceMode: false,
  timezone: "UTC",
};

const MEMBER = { ...ADMIN, orgRole: "member", userRole: "user" };

const SUPERADMIN_IN_SERVICE_MODE = {
  ...ADMIN,
  userRole: "superadmin",
  serviceMode: true,
};

function envelope(organizationId: string | null): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: {},
  };
}

describe.skipIf(!redisUrl)(
  "devtoolsJobsOverview on real Postgres and Redis",
  () => {
    let client: Redis;
    let queues: Queue[];

    async function addWaitingJob(
      queueName: string,
      jobId: string,
      organizationId: string | null,
    ): Promise<void> {
      const queue = new Queue(queueName, { connection: client, prefix });
      queues.push(queue);
      await queue.add("job", envelope(organizationId), { jobId });
    }

    beforeEach(async () => {
      client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
      queues = [];
      mockGetOrgContext.mockReset();
      mockGetOrgContext.mockResolvedValue(ADMIN);
      await resetDatabase();
    });

    afterEach(async () => {
      await Promise.all(queues.map((queue) => queue.close()));
      const keys = await client.keys(`${prefix}:*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
      await client.quit();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    it("returns the waiting count of a queue and zeros for an empty one", async () => {
      await addWaitingJob(PRUNE, "w-1", null);
      await addWaitingJob(PRUNE, "w-2", null);

      const result = await devtoolsJobsOverview();

      expect(result).toMatchObject({
        success: true,
        data: {
          counts: {
            [PRUNE]: {
              waiting: 2,
              active: 0,
              delayed: 0,
              failed: 0,
              completed: 0,
            },
            [PURGE]: {
              waiting: 0,
              active: 0,
              delayed: 0,
              failed: 0,
              completed: 0,
            },
          },
          workers: { live: [], noWorkerRunning: true },
        },
      });
    });

    it("returns the same counts and workers as the admin page query", async () => {
      await addWaitingJob(PRUNE, "w-1", null);
      const overview = await getJobsOverviewQuery();

      const result = await devtoolsJobsOverview();

      expect(result).toMatchObject({
        success: true,
        data: { counts: overview.counts, workers: overview.workers },
      });
    });

    it("exposes no organization id, name or job id from another organization's queued job", async () => {
      const owner = await createUser({ email: "other-owner@example.test" });
      const other = await createOrganization({
        name: "Other Tenant Ltd",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        members: [{ userId: owner.id, role: "owner" }],
      });
      await addWaitingJob(PRUNE, "other-tenant-job", other.id);

      const result = await devtoolsJobsOverview();

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(other.id);
      expect(serialized).not.toContain("Other Tenant Ltd");
      expect(serialized).not.toContain("other-tenant-job");
      expect(result).toMatchObject({
        success: true,
        data: { counts: { [PRUNE]: { waiting: 1 } } },
      });
    });

    it("is not found for an organization member who is not a global admin", async () => {
      mockGetOrgContext.mockResolvedValue(MEMBER);

      await expect(devtoolsJobsOverview()).rejects.toMatchObject({
        digest: "NEXT_HTTP_ERROR_FALLBACK;404",
      });
    });

    it("refuses service mode without a confirmation", async () => {
      mockGetOrgContext.mockResolvedValue(SUPERADMIN_IN_SERVICE_MODE);

      const result = await devtoolsJobsOverview();

      expect(result).toEqual({
        success: false,
        code: "core.service-mode-confirmation-required",
        error: "core.service-mode-confirmation-required",
      });
    });

    it("refuses service mode with a confirmation for another organization", async () => {
      mockGetOrgContext.mockResolvedValue(SUPERADMIN_IN_SERVICE_MODE);

      const result = await devtoolsJobsOverview({
        serviceModeConfirmed: true,
        organizationId: "org-2",
      });

      expect(result).toMatchObject({
        success: false,
        code: "core.service-mode-confirmation-required",
      });
    });

    it("returns the counts in service mode with the active organization confirmed", async () => {
      mockGetOrgContext.mockResolvedValue(SUPERADMIN_IN_SERVICE_MODE);
      await addWaitingJob(PRUNE, "w-1", null);

      const result = await devtoolsJobsOverview({
        serviceModeConfirmed: true,
        organizationId: "org-1",
      });

      expect(result).toMatchObject({
        success: true,
        data: { counts: { [PRUNE]: { waiting: 1 } } },
      });
    });
  },
);
