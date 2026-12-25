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

const { mockTrackAudit, mockGetAdminUserOrNull, mockGetOrgContext, prefix } =
  vi.hoisted(() => {
    const jobsPrefix = `jobs_cmds_${Math.random().toString(36).slice(2, 10)}_test`;
    process.env.JOBS_PREFIX = jobsPrefix;
    return {
      mockTrackAudit: vi.fn(),
      mockGetAdminUserOrNull: vi.fn(),
      mockGetOrgContext: vi.fn(),
      prefix: jobsPrefix,
    };
  });

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next-intl/server", async () => {
  const { createJobsIntlMock } = await import("./jobs-intl-fixture");
  return createJobsIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/server-registry.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/server-registry.generated")>();
  return {
    ...original,
    gatoConfig: {
      ...original.gatoConfig,
      modules: {
        ...original.gatoConfig.modules,
        jobs: {
          schedules: {
            "jobs.organization-schedules-tick-minutely": { enabled: false },
          },
        },
      },
    },
  };
});

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import type { JobEnvelope } from "@/shared/lib/jobs";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { retryJobCommand } from "../retry-job-command";
import { runNowCommand } from "../run-now-command";

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const PRUNE = "jobs.outbox-prune";

let orgOne: { id: string };
let orgTwo: { id: string };
let adminId: string;
let memberId: string;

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
    failedReportedAt: "2026-01-01T00:00:00.000Z",
    payload,
  };
}

function contextFor(overrides: Record<string, unknown> = {}) {
  return {
    userId: adminId,
    organizationId: orgOne.id,
    orgRole: "owner",
    userRole: "admin",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
    ...overrides,
  };
}

function auditedEvents(): Array<Record<string, unknown>> {
  return mockTrackAudit.mock.calls.map(
    (call) => call[0] as Record<string, unknown>,
  );
}

async function outboxRows() {
  return withoutTenantScope("test: read every outbox row", () =>
    prisma.jobOutbox.findMany({
      select: { id: true, job: true, envelope: true, organizationId: true },
    }),
  );
}

describe.skipIf(!redisUrl)(
  "jobs admin commands on real Postgres and Redis",
  () => {
    let client: Redis;
    let queue: Queue;
    let worker: Worker;

    async function failedJobOf(organizationId: string): Promise<void> {
      await queue.add("job", envelope(organizationId, { token: "secret" }), {
        jobId: "f-1",
      });
      const token = `token-${randomUUID()}`;
      const job = await worker.getNextJob(token);
      await job?.moveToFailed(new Error("boom"), token, false);
    }

    async function stateOf(jobId: string): Promise<string> {
      const job = await queue.getJob(jobId);
      return job === undefined ? "missing" : await job.getState();
    }

    beforeEach(async () => {
      client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
      queue = new Queue(PRUNE, { connection: client, prefix });
      worker = new Worker(PRUNE, async () => undefined, {
        connection: client,
        prefix,
        autorun: false,
      });
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      await resetDatabase();
      const admin = await createUser({
        email: "admin@example.test",
        role: "admin",
      });
      const member = await createUser({ email: "member@example.test" });
      adminId = admin.id;
      memberId = member.id;
      orgOne = await createOrganization({
        name: "Org One",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        members: [{ userId: admin.id, role: "owner" }],
      });
      orgTwo = await createOrganization({
        name: "Org Two",
        createdAt: new Date("2026-02-01T00:00:00.000Z"),
        members: [{ userId: member.id, role: "owner" }],
      });
      mockTrackAudit.mockReset();
      mockTrackAudit.mockResolvedValue(undefined);
      mockGetAdminUserOrNull.mockReset();
      mockGetAdminUserOrNull.mockResolvedValue({ id: adminId, role: "admin" });
      mockGetOrgContext.mockReset();
      mockGetOrgContext.mockImplementation(async () => contextFor());
    });

    afterEach(async () => {
      await worker.close(true);
      await queue.close();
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

    describe("jobs.retry", () => {
      it("retries another organization's failed job, clears failedReportedAt and audits only in the admin's organization", async () => {
        await failedJobOf(orgTwo.id);

        const result = await retryJobCommand({ job: PRUNE, jobId: "f-1" });

        expect(result).toEqual({
          success: true,
          data: { job: PRUNE, jobId: "f-1" },
        });
        expect(await stateOf("f-1")).toBe("waiting");
        const retried = await queue.getJob("f-1");
        expect((retried?.data as JobEnvelope).failedReportedAt).toBeNull();
        expect(auditedEvents()).toEqual([
          {
            action: "job.retried",
            entityType: "job",
            entityId: "f-1",
            actorUserId: adminId,
            organizationId: orgOne.id,
            channel: "WEB",
            serviceMode: false,
            impersonatedBy: null,
            newData: { outcome: "succeeded", job: PRUNE, jobId: "f-1" },
          },
        ]);
      });

      it("refuses a job that is not failed and leaks nothing about its organization into the row", async () => {
        await queue.add("job", envelope(orgTwo.id, { token: "secret" }), {
          jobId: "w-1",
        });

        const result = await retryJobCommand({ job: PRUNE, jobId: "w-1" });

        expect(result).toEqual({
          success: false,
          code: "jobs.job-not-failed",
          error: "The job is no longer failed",
        });
        expect(auditedEvents()).toHaveLength(1);
        expect(auditedEvents()[0]).toMatchObject({
          action: "job.retried",
          organizationId: orgOne.id,
          newData: { outcome: "refused", code: "not-failed" },
        });
        const serialized = JSON.stringify(auditedEvents());
        expect(serialized).not.toContain(orgTwo.id);
        expect(serialized).not.toContain("Org Two");
        expect(serialized).not.toContain("secret");
        expect(
          auditedEvents().filter((event) => event.organizationId === orgTwo.id),
        ).toEqual([]);
      });

      it("refuses an id that does not exist as not-found", async () => {
        const result = await retryJobCommand({ job: PRUNE, jobId: "ghost" });

        expect(result).toEqual({
          success: false,
          code: "jobs.job-not-found",
          error: "The job no longer exists",
        });
        expect(auditedEvents()).toHaveLength(1);
        expect(auditedEvents()[0]?.newData).toEqual({
          outcome: "refused",
          code: "not-found",
        });
      });

      it("refuses an unregistered job name as unknown-job", async () => {
        const result = await retryJobCommand({ job: "ghost.job", jobId: "1" });

        expect(result.success).toBe(false);
        expect(auditedEvents()).toHaveLength(1);
        expect(auditedEvents()[0]?.newData).toEqual({
          outcome: "refused",
          code: "unknown-job",
        });
      });

      it("refuses the second retry of the same job and audits both attempts", async () => {
        await failedJobOf(orgTwo.id);

        const first = await retryJobCommand({ job: PRUNE, jobId: "f-1" });
        const second = await retryJobCommand({ job: PRUNE, jobId: "f-1" });

        expect(first.success).toBe(true);
        expect(second.success).toBe(false);
        expect(auditedEvents().map((event) => event.newData)).toEqual([
          { outcome: "succeeded", job: PRUNE, jobId: "f-1" },
          { outcome: "refused", code: "not-failed" },
        ]);
      });

      it.each([
        ["a member", "member", "user"],
        ["an organization owner", "owner", "user"],
      ])(
        "%s cannot retry: the job stays failed and nothing is audited",
        async (_label, orgRole, userRole) => {
          await failedJobOf(orgTwo.id);
          mockGetAdminUserOrNull.mockResolvedValue(null);
          mockGetOrgContext.mockImplementation(async () =>
            contextFor({ userId: memberId, orgRole, userRole }),
          );

          const result = await retryJobCommand({ job: PRUNE, jobId: "f-1" });

          expect(result.success).toBe(false);
          expect(await stateOf("f-1")).toBe("failed");
          expect(mockTrackAudit).not.toHaveBeenCalled();
        },
      );

      it("rejects invalid input without touching the queue or the audit log", async () => {
        await failedJobOf(orgTwo.id);

        const result = await retryJobCommand({});

        expect(result.success).toBe(false);
        expect(await stateOf("f-1")).toBe("failed");
        expect(mockTrackAudit).not.toHaveBeenCalled();
      });

      it("audits serviceMode true for a confirmed superadmin in service mode", async () => {
        await failedJobOf(orgTwo.id);
        mockGetOrgContext.mockImplementation(async () =>
          contextFor({ userRole: "superadmin", serviceMode: true }),
        );

        const result = await retryJobCommand(
          { job: PRUNE, jobId: "f-1" },
          { serviceModeConfirmed: true, organizationId: orgOne.id },
        );

        expect(result.success).toBe(true);
        expect(auditedEvents()).toHaveLength(1);
        expect(auditedEvents()[0]?.serviceMode).toBe(true);
      });
    });

    describe("jobs.run-now", () => {
      it("enqueues the enabled app-wide schedule with the admin as actor and audits in the admin's organization", async () => {
        const result = await runNowCommand({
          scheduleId: "jobs.outbox-prune-daily",
        });

        const rows = await outboxRows();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          job: PRUNE,
          organizationId: null,
          envelope: expect.objectContaining({
            organizationId: null,
            actorUserId: adminId,
            serviceMode: false,
            payload: {},
          }),
        });
        expect(result).toEqual({
          success: true,
          data: { job: PRUNE, outboxId: rows[0]?.id },
        });
        expect(auditedEvents()).toEqual([
          {
            action: "job.triggered",
            entityType: "job",
            entityId: "jobs.outbox-prune-daily",
            actorUserId: adminId,
            organizationId: orgOne.id,
            channel: "WEB",
            serviceMode: false,
            impersonatedBy: null,
            newData: {
              outcome: "succeeded",
              job: PRUNE,
              jobId: rows[0]?.id,
              scheduleId: "jobs.outbox-prune-daily",
            },
          },
        ]);
      });

      it("enqueues the system job and audits inside the request scope of the admin's organization", async () => {
        const scopes: (string | undefined)[] = [];
        mockTrackAudit.mockImplementation(async () => {
          scopes.push(currentRequestOrganization());
        });

        const result = await runNowCommand({
          scheduleId: "jobs.outbox-prune-daily",
        });

        expect(result).toMatchObject({ success: true, data: { job: PRUNE } });
        expect(await outboxRows()).toHaveLength(1);
        expect(scopes).toEqual([orgOne.id]);
      });

      it("refuses a schedule disabled in the project config and enqueues nothing", async () => {
        const result = await runNowCommand({
          scheduleId: "jobs.organization-schedules-tick-minutely",
        });

        expect(result.success).toBe(false);
        expect(await outboxRows()).toEqual([]);
        expect(auditedEvents()).toHaveLength(1);
        expect(auditedEvents()[0]).toMatchObject({
          action: "job.triggered",
          entityId: "jobs.organization-schedules-tick-minutely",
          organizationId: orgOne.id,
          newData: { outcome: "refused", code: "schedule-disabled" },
        });
      });

      it("refuses an unregistered schedule id as unknown-job and enqueues nothing", async () => {
        const result = await runNowCommand({ scheduleId: "jobs.ghost-daily" });

        expect(result.success).toBe(false);
        expect(await outboxRows()).toEqual([]);
        expect(auditedEvents()).toHaveLength(1);
        expect(auditedEvents()[0]?.newData).toEqual({
          outcome: "refused",
          code: "unknown-job",
        });
      });

      it.each([
        ["a member", "member", "user"],
        ["an organization owner", "owner", "user"],
      ])(
        "%s cannot trigger: nothing is enqueued or audited",
        async (_label, orgRole, userRole) => {
          mockGetAdminUserOrNull.mockResolvedValue(null);
          mockGetOrgContext.mockImplementation(async () =>
            contextFor({ userId: memberId, orgRole, userRole }),
          );

          const result = await runNowCommand({
            scheduleId: "jobs.outbox-prune-daily",
          });

          expect(result.success).toBe(false);
          expect(await outboxRows()).toEqual([]);
          expect(mockTrackAudit).not.toHaveBeenCalled();
        },
      );

      it("rejects invalid input without enqueuing or auditing", async () => {
        const result = await runNowCommand({});

        expect(result.success).toBe(false);
        expect(await outboxRows()).toEqual([]);
        expect(mockTrackAudit).not.toHaveBeenCalled();
      });

      it("audits serviceMode true for a confirmed superadmin in service mode", async () => {
        mockGetOrgContext.mockImplementation(async () =>
          contextFor({ userRole: "superadmin", serviceMode: true }),
        );

        const result = await runNowCommand(
          { scheduleId: "jobs.outbox-prune-daily" },
          { serviceModeConfirmed: true, organizationId: orgOne.id },
        );

        expect(result.success).toBe(true);
        expect(auditedEvents()).toHaveLength(1);
        expect(auditedEvents()[0]?.serviceMode).toBe(true);
      });

      it("never files a row under the other organization", async () => {
        await runNowCommand({ scheduleId: "jobs.outbox-prune-daily" });
        await runNowCommand({ scheduleId: "jobs.ghost-daily" });

        expect(
          auditedEvents().filter((event) => event.organizationId === orgTwo.id),
        ).toEqual([]);
        expect(auditedEvents()).toHaveLength(2);
      });
    });
  },
);
