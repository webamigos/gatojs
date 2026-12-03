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
import { createJobEnqueuer } from "@/shared/lib/jobs/enqueue";
import { createJobRegistry } from "@/shared/lib/jobs/registry";
import type { JobMap } from "@/shared/lib/jobs";
import {
  createMemoryJobRuntime,
  createTestJobContext,
} from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { jobs } from "../../jobs";
import { pruneAuditLogs } from "../jobs/prune-audit-logs";

const ENQUEUED_AT = new Date("2026-11-28T10:00:00.000Z");

let orgA: { id: string };
let orgB: { id: string };

function seedRows(
  organizationId: string,
  createdAts: Date[],
): Promise<unknown> {
  return withoutTenantScope("test setup", () =>
    prisma.auditLog.createMany({
      data: createdAts.map((createdAt) => ({
        organizationId,
        action: "member.invited",
        entityType: "invitation",
        createdAt,
      })),
    }),
  );
}

function manyRows(count: number, startsAt: string): Date[] {
  const start = new Date(startsAt).getTime();
  return Array.from({ length: count }, (_, index) => new Date(start + index));
}

function prune(
  organizationId: string,
  olderThanDays = 365,
  enqueuedAt = ENQUEUED_AT,
) {
  return runInOrganizationScope(organizationId, () =>
    pruneAuditLogs(
      olderThanDays,
      createTestJobContext({ organizationId, enqueuedAt }),
    ),
  );
}

function memberInvitedCount(organizationId: string): Promise<number> {
  return prisma.auditLog.count({
    where: { organizationId, action: "member.invited" },
  });
}

function prunedRows(organizationId: string) {
  return prisma.auditLog.findMany({
    where: { organizationId, action: "audit-log.pruned" },
  });
}

beforeEach(async () => {
  await resetDatabase();
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("audit log retention on a real database", () => {
  it("deletes a row at 2025-11-27T23:59:59Z and keeps one at 2025-11-28T00:00:00Z", async () => {
    await seedRows(orgA.id, [
      new Date("2025-11-27T23:59:59.000Z"),
      new Date("2025-11-28T00:00:00.000Z"),
      new Date("2026-11-01T00:00:00.000Z"),
    ]);

    await prune(orgA.id);

    const remaining = await prisma.auditLog.findMany({
      where: { organizationId: orgA.id, action: "member.invited" },
      orderBy: { createdAt: "asc" },
    });
    expect(remaining.map((row) => row.createdAt.toISOString())).toEqual([
      "2025-11-28T00:00:00.000Z",
      "2026-11-01T00:00:00.000Z",
    ]);
  });

  it("deletes 12001 old rows and writes exactly one SYSTEM audit row", async () => {
    await seedRows(orgA.id, manyRows(12_001, "2020-01-01T00:00:00.000Z"));
    await seedRows(orgA.id, [new Date("2026-11-01T00:00:00.000Z")]);

    await prune(orgA.id);

    expect(await memberInvitedCount(orgA.id)).toBe(1);
    const audit = await prunedRows(orgA.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      organizationId: orgA.id,
      userId: null,
      action: "audit-log.pruned",
      entityType: "audit_log",
      channel: "SYSTEM",
      newData: {
        deleted: 12_001,
        cutoff: "2025-11-28T00:00:00.000Z",
        olderThanDays: 365,
      },
    });
  });

  it("deletes exactly 5000 old rows and 10000 old rows completely", async () => {
    await seedRows(orgA.id, manyRows(10_000, "2020-01-01T00:00:00.000Z"));

    await prune(orgA.id);

    expect(await memberInvitedCount(orgA.id)).toBe(0);
    const audit = await prunedRows(orgA.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.newData).toMatchObject({ deleted: 10_000 });
  });

  it("writes no audit row when nothing is old enough", async () => {
    await seedRows(orgA.id, [new Date("2026-11-01T00:00:00.000Z")]);

    await prune(orgA.id);

    expect(await memberInvitedCount(orgA.id)).toBe(1);
    expect(await prunedRows(orgA.id)).toHaveLength(0);
  });

  it("writes no audit row for an empty log", async () => {
    await prune(orgA.id);

    expect(await prunedRows(orgA.id)).toHaveLength(0);
  });

  it("deletes the same set on a retry whose clock moved a day", async () => {
    await seedRows(orgA.id, [
      new Date("2025-11-27T12:00:00.000Z"),
      new Date("2025-11-28T12:00:00.000Z"),
    ]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T10:00:00.000Z"));

    await prune(orgA.id);

    const remaining = await prisma.auditLog.findMany({
      where: { organizationId: orgA.id, action: "member.invited" },
    });
    expect(remaining.map((row) => row.createdAt.toISOString())).toEqual([
      "2025-11-28T12:00:00.000Z",
    ]);
  });

  it("leaves another organization's old rows untouched", async () => {
    await seedRows(orgA.id, manyRows(6, "2020-01-01T00:00:00.000Z"));
    await seedRows(orgB.id, manyRows(7, "2020-01-01T00:00:00.000Z"));

    await prune(orgA.id);

    expect(await memberInvitedCount(orgA.id)).toBe(0);
    expect(await memberInvitedCount(orgB.id)).toBe(7);
    expect(await prunedRows(orgB.id)).toHaveLength(0);
    const audit = await prunedRows(orgA.id);
    expect(audit[0]?.newData).toMatchObject({ deleted: 6 });
  });

  it("honours olderThanDays of 30", async () => {
    await seedRows(orgA.id, [
      new Date("2026-10-28T23:59:59.000Z"),
      new Date("2026-10-29T00:00:00.000Z"),
    ]);

    await prune(orgA.id, 30);

    const remaining = await prisma.auditLog.findMany({
      where: { organizationId: orgA.id, action: "member.invited" },
    });
    expect(remaining.map((row) => row.createdAt.toISOString())).toEqual([
      "2026-10-29T00:00:00.000Z",
    ]);
  });

  it("stops a delete that lacks the organization filter through the tenant guard", async () => {
    await seedRows(orgB.id, manyRows(2, "2020-01-01T00:00:00.000Z"));

    await expect(
      runInOrganizationScope(orgA.id, () =>
        prisma.auditLog.deleteMany({
          where: { createdAt: { lt: ENQUEUED_AT } },
        }),
      ),
    ).rejects.toMatchObject({ name: "TenantScopeError" });

    expect(await memberInvitedCount(orgB.id)).toBe(2);
  });

  it("runs end to end through the memory runtime as a SYSTEM audit row", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(ENQUEUED_AT);
    await seedRows(orgA.id, manyRows(3, "2020-01-01T00:00:00.000Z"));
    await seedRows(orgB.id, manyRows(3, "2020-01-01T00:00:00.000Z"));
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
      { organizationId: orgA.id, actorUserId: null, serviceMode: false },
      "audit-logs.prune",
      { olderThanDays: 365 },
    );
    const runs = await runtime.drain();

    expect(runs.map((run) => run.status)).toEqual(["completed"]);
    expect(await memberInvitedCount(orgA.id)).toBe(0);
    expect(await memberInvitedCount(orgB.id)).toBe(3);
    const audit = await prunedRows(orgA.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ channel: "SYSTEM", userId: null });
    expect(audit[0]?.newData).toMatchObject({
      deleted: 3,
      cutoff: "2025-11-28T00:00:00.000Z",
    });
  });
});
