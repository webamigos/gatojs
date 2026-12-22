// @vitest-environment node
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { JobMap } from "@/shared/lib/jobs";
import { createJobEnqueuer } from "@/shared/lib/jobs/enqueue";
import { createJobRegistry } from "@/shared/lib/jobs/registry";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { jobs } from "../../jobs";

let user: { id: string };
let organizations: { id: string }[];

async function seedAccountRows(createdAts: string[]): Promise<void> {
  await prisma.accountAuditLog.createMany({
    data: createdAts.map((createdAt) => ({
      subjectUserId: user.id,
      actorUserId: user.id,
      action: "account.profile_updated",
      createdAt: new Date(createdAt),
    })),
  });
}

async function runPruneAccounts(olderThanDays: number) {
  const registry = createJobRegistry({
    jobs: [{ module: "audit-logs", value: jobs as unknown as JobMap }],
    schedules: [],
  });
  const runtime = createMemoryJobRuntime({ registry });
  const enqueueJob = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
  await enqueueJob(
    { organizationId: null, actorUserId: null, serviceMode: false },
    "audit-logs.prune-accounts",
    { olderThanDays },
  );
  return runtime.drain();
}

async function remainingAccountRows(): Promise<string[]> {
  const rows = await prisma.accountAuditLog.findMany({
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) => row.createdAt.toISOString());
}

beforeEach(async () => {
  await resetDatabase();
  user = await createUser({ email: "u1@a.example" });
  organizations = [
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2020-01-01T00:00:00.000Z"),
      members: [{ userId: user.id, role: "owner" }],
    }),
    await createOrganization({
      name: "Org B",
      createdAt: new Date("2020-02-01T00:00:00.000Z"),
      members: [],
    }),
  ];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-10T10:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the audit-logs.prune-accounts job on a real database", () => {
  it("deletes account rows from before the cutoff, keeps later ones and writes no audit row", async () => {
    await seedAccountRows([
      "2026-01-09T23:59:59.999Z",
      "2026-01-10T00:00:00.000Z",
      "2026-01-10T00:00:01.000Z",
    ]);

    const runs = await runPruneAccounts(365);

    expect(runs.map(({ status, error }) => ({ status, error }))).toEqual([
      { status: "completed", error: null },
    ]);
    expect(await remainingAccountRows()).toEqual([
      "2026-01-10T00:00:00.000Z",
      "2026-01-10T00:00:01.000Z",
    ]);
    expect(
      await withoutTenantScope("test assertion", () => prisma.auditLog.count()),
    ).toBe(0);
  });

  it("leaves the old organization rows of both organizations untouched", async () => {
    await seedAccountRows(["2020-01-01T00:00:00.000Z"]);
    for (const { id } of organizations) {
      await prisma.auditLog.create({
        data: {
          organizationId: id,
          action: "member.invited",
          entityType: "invitation",
          createdAt: new Date("2020-01-01T00:00:00.000Z"),
        },
      });
    }

    await runPruneAccounts(365);

    expect(await remainingAccountRows()).toEqual([]);
    for (const { id } of organizations) {
      expect(
        await prisma.auditLog.count({ where: { organizationId: id } }),
      ).toBe(1);
    }
  });
});
