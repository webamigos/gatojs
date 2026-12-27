import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { mockTrackAudit, mockGetAdminUserOrNull, mockGetOrgContext } =
  vi.hoisted(() => ({
    mockTrackAudit: vi.fn(),
    mockGetAdminUserOrNull: vi.fn(),
    mockGetOrgContext: vi.fn(),
  }));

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
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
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
  const { fixtureRegistry } = await import("./registry-fixture");
  const { jobRuntimes } =
    await importOriginal<typeof import("@/server-registry.generated")>();
  return {
    ...fixtureRegistry,
    gatoConfig: {
      ...fixtureRegistry.gatoConfig,
      security: { requestTenantGuard: "error" },
    },
    jobRuntimes,
  };
});

import { enqueueJob } from "@/shared/lib/jobs/enqueue-job";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { runOrganizationSchedulesTick } from "../../../runtime/organization-schedules";
import { runNowCommand } from "../run-now-command";

const SCHEDULE = "jobs.fixture-org-daily";
const YESTERDAY_SLOT = "2026-11-26T09:00:00.000Z";
const TODAY_SLOT = "2026-11-27T09:00:00.000Z";

let orgA: { id: string };
let orgB: { id: string };
let adminId: string;
let memberId: string;

function actIn(
  organizationId: string,
  overrides: Record<string, unknown> = {},
): void {
  mockGetOrgContext.mockResolvedValue({
    userId: adminId,
    organizationId,
    orgRole: "owner",
    userRole: "admin",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
    ...overrides,
  });
}

function outboxRows() {
  return withoutTenantScope("test: read every outbox row", () =>
    prisma.jobOutbox.findMany({
      select: { id: true, job: true, envelope: true, organizationId: true },
    }),
  );
}

async function rowsPerOrganization() {
  const owners = (await outboxRows()).map((row) => row.organizationId);
  return {
    a: owners.filter((id) => id === orgA.id).length,
    b: owners.filter((id) => id === orgB.id).length,
    all: owners.length,
  };
}

function slotRows() {
  return withoutTenantScope("test: read every slot", () =>
    prisma.jobOrganizationSlot.findMany({
      orderBy: { organizationId: "asc" },
      select: {
        id: true,
        organizationId: true,
        scheduleId: true,
        lastSlotAt: true,
      },
    }),
  );
}

async function seedSlots(): Promise<void> {
  await withoutTenantScope("test: slot fixture", () =>
    prisma.jobOrganizationSlot.createMany({
      data: [orgA.id, orgB.id].map((organizationId) => ({
        organizationId,
        scheduleId: SCHEDULE,
        lastSlotAt: new Date(YESTERDAY_SLOT),
      })),
    }),
  );
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  adminId = (await createUser({ email: "admin@example.test", role: "admin" }))
    .id;
  memberId = (await createUser({ email: "member@example.test" })).id;
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: adminId, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: memberId, role: "owner" }],
  });
  mockTrackAudit.mockReset();
  mockTrackAudit.mockResolvedValue(undefined);
  mockGetAdminUserOrNull.mockReset();
  mockGetAdminUserOrNull.mockResolvedValue({ id: adminId, role: "admin" });
  mockGetOrgContext.mockReset();
  actIn(orgA.id);
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("running a schedule of organizations by hand on real Postgres", () => {
  it("writes one outbox row for the active organization and none for the other", async () => {
    const result = await runNowCommand({
      scheduleId: SCHEDULE,
      shownOrganizationId: orgA.id,
    });

    const rows = await outboxRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      job: "jobs.fixture-org",
      organizationId: orgA.id,
      envelope: expect.objectContaining({
        organizationId: orgA.id,
        actorUserId: adminId,
        serviceMode: false,
        payload: {},
      }),
    });
    expect(result).toEqual({
      success: true,
      data: { job: "jobs.fixture-org", outboxId: rows[0]?.id },
    });
    expect(mockTrackAudit.mock.calls).toEqual([
      [
        {
          action: "job.triggered",
          entityType: "job",
          entityId: SCHEDULE,
          actorUserId: adminId,
          organizationId: orgA.id,
          channel: "WEB",
          serviceMode: false,
          impersonatedBy: null,
          newData: {
            outcome: "succeeded",
            job: "jobs.fixture-org",
            jobId: rows[0]?.id,
            scheduleId: SCHEDULE,
          },
        },
      ],
    ]);
  });

  it("writes no row for either organization when the button names the other one", async () => {
    const result = await runNowCommand({
      scheduleId: SCHEDULE,
      shownOrganizationId: orgB.id,
    });

    expect(await outboxRows()).toEqual([]);
    expect(result).toEqual({
      success: false,
      code: "jobs.organization-switched",
      error: "You have switched to another organization. Refresh the page.",
    });
    expect(mockTrackAudit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockTrackAudit.mock.calls)).not.toContain(orgB.id);
  });

  it("writes no row when the input names no organization", async () => {
    const result = await runNowCommand({ scheduleId: SCHEDULE });

    expect(result).toMatchObject({
      success: false,
      code: "jobs.run-now-failed",
    });
    expect(await outboxRows()).toEqual([]);
  });

  it("leaves every slot row as it was", async () => {
    await seedSlots();
    const before = await slotRows();

    const result = await runNowCommand({
      scheduleId: SCHEDULE,
      shownOrganizationId: orgA.id,
    });

    expect(result.success).toBe(true);
    expect(before).toHaveLength(2);
    expect(await slotRows()).toEqual(before);
  });

  it("creates no slot for an organization that has none", async () => {
    const result = await runNowCommand({
      scheduleId: SCHEDULE,
      shownOrganizationId: orgA.id,
    });

    expect(result.success).toBe(true);
    expect(await slotRows()).toEqual([]);
  });

  it("does not replace the planned run: both organizations still get theirs", async () => {
    await seedSlots();
    await runNowCommand({ scheduleId: SCHEDULE, shownOrganizationId: orgA.id });

    await runOrganizationSchedulesTick({
      schedules: [
        {
          id: SCHEDULE,
          module: "jobs",
          job: "jobs.fixture-org",
          scope: "organization",
          cron: "0 9 * * *",
          timezone: "organization",
          settings: {},
        },
      ],
      now: new Date("2026-11-27T09:00:30.000Z"),
      appTimezone: "UTC",
      enqueue: enqueueJob,
    });

    expect(await rowsPerOrganization()).toEqual({ a: 2, b: 1, all: 3 });
    expect(
      (await slotRows()).map(({ lastSlotAt }) => lastSlotAt.toISOString()),
    ).toEqual([TODAY_SLOT, TODAY_SLOT]);
  });

  it("writes a row for each of two calls at the same moment, both for the active organization", async () => {
    const results = await Promise.all([
      runNowCommand({ scheduleId: SCHEDULE, shownOrganizationId: orgA.id }),
      runNowCommand({ scheduleId: SCHEDULE, shownOrganizationId: orgA.id }),
    ]);

    expect(results.map(({ success }) => success)).toEqual([true, true]);
    expect(await rowsPerOrganization()).toEqual({ a: 2, b: 0, all: 2 });
  });

  it("in service mode runs only for the confirmed active organization", async () => {
    actIn(orgB.id, { userRole: "superadmin", serviceMode: true });

    const unconfirmed = await runNowCommand({
      scheduleId: SCHEDULE,
      shownOrganizationId: orgB.id,
    });
    const confirmedForA = await runNowCommand(
      { scheduleId: SCHEDULE, shownOrganizationId: orgB.id },
      { serviceModeConfirmed: true, organizationId: orgA.id },
    );
    expect([unconfirmed.success, confirmedForA.success]).toEqual([
      false,
      false,
    ]);
    expect(await outboxRows()).toEqual([]);

    const confirmed = await runNowCommand(
      { scheduleId: SCHEDULE, shownOrganizationId: orgB.id },
      { serviceModeConfirmed: true, organizationId: orgB.id },
    );

    expect(confirmed.success).toBe(true);
    expect(await rowsPerOrganization()).toEqual({ a: 0, b: 1, all: 1 });
    expect((await outboxRows())[0]?.envelope).toMatchObject({
      organizationId: orgB.id,
      serviceMode: true,
    });
  });

  it("writes nothing for the owner of the organization without a global role", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    actIn(orgB.id, { userId: memberId, userRole: "user" });

    const result = await runNowCommand({
      scheduleId: SCHEDULE,
      shownOrganizationId: orgB.id,
    });

    expect(result).toMatchObject({
      success: false,
      code: "jobs.run-now-denied",
    });
    expect(await outboxRows()).toEqual([]);
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("writes nothing for a disabled schedule", async () => {
    const result = await runNowCommand({
      scheduleId: "jobs.fixture-org-off",
      shownOrganizationId: orgA.id,
    });

    expect(result).toMatchObject({
      success: false,
      code: "jobs.schedule-disabled",
    });
    expect(await outboxRows()).toEqual([]);
  });
});
