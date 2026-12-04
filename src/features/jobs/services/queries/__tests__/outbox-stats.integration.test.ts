import type { Prisma } from "@/generated/prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { readOutboxStats } from "../outbox-stats";

const NOW = new Date("2026-12-04T12:00:00.000Z");
const KNOWN = ["jobs-test.render", "jobs-test.mail"];

let orgA: { id: string };
let orgB: { id: string };

function envelope(organizationId: string | null): Prisma.InputJsonObject {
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

function secondsBeforeNow(seconds: number): Date {
  return new Date(NOW.getTime() - seconds * 1000);
}

async function createRow(input: {
  organizationId?: string | null;
  job?: string;
  createdAt?: Date;
  dispatchedAt?: Date | null;
  dispatchAttempts?: number;
}): Promise<void> {
  const organizationId =
    input.organizationId === undefined ? orgA.id : input.organizationId;
  await withoutTenantScope("test: outbox fixture", () =>
    prisma.jobOutbox.create({
      data: {
        organizationId,
        job: input.job ?? "jobs-test.render",
        envelope: envelope(organizationId),
        createdAt: input.createdAt ?? secondsBeforeNow(10),
        availableAt: input.createdAt ?? secondsBeforeNow(10),
        dispatchedAt: input.dispatchedAt ?? null,
        dispatchAttempts: input.dispatchAttempts ?? 0,
      },
    }),
  );
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("readOutboxStats on a real database", () => {
  it("counts pending rows of every organization and of system jobs together", async () => {
    await createRow({ organizationId: orgA.id });
    await createRow({ organizationId: orgA.id });
    await createRow({ organizationId: orgB.id });
    await createRow({ organizationId: orgB.id });
    await createRow({ organizationId: orgB.id });
    await createRow({ organizationId: null });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.pendingCount).toBe(6);
  });

  it("does not count a dispatched row as pending", async () => {
    await createRow({ dispatchedAt: secondsBeforeNow(5) });
    await createRow({});

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.pendingCount).toBe(1);
  });

  it("reports the age in seconds of the oldest pending row", async () => {
    await createRow({
      organizationId: orgA.id,
      createdAt: secondsBeforeNow(120),
    });
    await createRow({
      organizationId: orgB.id,
      createdAt: secondsBeforeNow(60),
    });
    await createRow({ organizationId: null, createdAt: secondsBeforeNow(5) });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.oldestPendingSeconds).toBe(120);
  });

  it("ignores a dispatched row when looking for the oldest pending one", async () => {
    await createRow({
      createdAt: secondsBeforeNow(900),
      dispatchedAt: secondsBeforeNow(800),
    });
    await createRow({ createdAt: secondsBeforeNow(120) });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.oldestPendingSeconds).toBe(120);
  });

  it("returns zero counts and a null age when nothing is pending", async () => {
    await createRow({ dispatchedAt: secondsBeforeNow(5) });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats).toEqual({
      pendingCount: 0,
      oldestPendingSeconds: null,
      failingDispatchCount: 0,
      unknownJobCount: 0,
    });
  });

  it("returns zero counts and a null age for an empty table", async () => {
    expect(await readOutboxStats({ now: NOW, knownJobs: KNOWN })).toEqual({
      pendingCount: 0,
      oldestPendingSeconds: null,
      failingDispatchCount: 0,
      unknownJobCount: 0,
    });
  });

  it("counts a pending row with 10 dispatch attempts as failing and one with 9 as healthy", async () => {
    await createRow({ dispatchAttempts: 10 });
    await createRow({ dispatchAttempts: 9 });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.pendingCount).toBe(2);
    expect(stats.failingDispatchCount).toBe(1);
  });

  it("counts every pending row with at least 10 attempts across organizations", async () => {
    await createRow({ organizationId: orgA.id, dispatchAttempts: 11 });
    await createRow({ organizationId: orgB.id, dispatchAttempts: 25 });
    await createRow({ organizationId: null, dispatchAttempts: 10 });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.failingDispatchCount).toBe(3);
  });

  it("does not count a dispatched row as failing whatever its attempts", async () => {
    await createRow({
      dispatchAttempts: 12,
      dispatchedAt: secondsBeforeNow(5),
    });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.failingDispatchCount).toBe(0);
  });

  it("counts a pending row whose job is not registered as unknown", async () => {
    await createRow({ job: "jobs-test.render" });
    await createRow({ job: "jobs-test.mail" });
    await createRow({ job: "ghost.removed-job" });
    await createRow({ job: "ghost.other-job", organizationId: orgB.id });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.pendingCount).toBe(4);
    expect(stats.unknownJobCount).toBe(2);
  });

  it("does not count a dispatched row with an unregistered job as unknown", async () => {
    await createRow({
      job: "ghost.removed-job",
      dispatchedAt: secondsBeforeNow(5),
    });

    const stats = await readOutboxStats({ now: NOW, knownJobs: KNOWN });

    expect(stats.unknownJobCount).toBe(0);
  });

  it("treats every pending row as unknown when no job is registered", async () => {
    await createRow({ job: "jobs-test.render" });
    await createRow({ job: "jobs-test.mail" });

    const stats = await readOutboxStats({ now: NOW, knownJobs: [] });

    expect(stats.unknownJobCount).toBe(2);
  });
});
