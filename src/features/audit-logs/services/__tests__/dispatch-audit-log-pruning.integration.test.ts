// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { enqueueJob } = vi.hoisted(() => ({ enqueueJob: vi.fn() }));

vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob }));

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { dispatchAuditLogPruning } from "../jobs/dispatch-audit-log-pruning";
import { testId } from "@/test/ids";

beforeEach(async () => {
  await resetDatabase();
  enqueueJob.mockReset();
  enqueueJob.mockResolvedValue({
    outboxId: testId("outbox-1"),
    duplicate: false,
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("dispatchAuditLogPruning", () => {
  it("enqueues audit-logs.prune once for every existing organization and audit-logs.prune-accounts once", async () => {
    const first = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [],
    });
    const second = await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [],
    });
    const third = await createOrganization({
      name: "Org C",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [],
    });

    await dispatchAuditLogPruning(
      { olderThanDays: 30 },
      createTestJobContext(),
    );

    expect(enqueueJob).toHaveBeenCalledTimes(4);
    const calls = enqueueJob.mock.calls.map((call) => ({
      origin: call[0],
      name: call[1],
      payload: call[2],
    }));
    for (const organization of [first, second, third]) {
      expect(calls).toContainEqual({
        origin: {
          organizationId: organization.id,
          actorUserId: null,
          serviceMode: false,
        },
        name: "audit-logs.prune",
        payload: { olderThanDays: 30 },
      });
    }
    expect(calls[3]).toEqual({
      origin: { organizationId: null, actorUserId: null, serviceMode: false },
      name: "audit-logs.prune-accounts",
      payload: { olderThanDays: 30 },
    });
  });

  it("enqueues only audit-logs.prune-accounts when there are no organizations", async () => {
    await dispatchAuditLogPruning(
      { olderThanDays: 365 },
      createTestJobContext(),
    );

    expect(enqueueJob.mock.calls).toEqual([
      [
        { organizationId: null, actorUserId: null, serviceMode: false },
        "audit-logs.prune-accounts",
        { olderThanDays: 365 },
      ],
    ]);
  });

  it("passes the payload's olderThanDays through unchanged", async () => {
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [],
    });

    await dispatchAuditLogPruning(
      { olderThanDays: 3650 },
      createTestJobContext(),
    );

    expect(enqueueJob.mock.calls.map((call) => call[2])).toEqual([
      { olderThanDays: 3650 },
      { olderThanDays: 3650 },
    ]);
  });

  it("rejects when enqueueing fails so the dispatch job is retried", async () => {
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [],
    });
    enqueueJob.mockRejectedValue(new Error("redis down"));

    await expect(
      dispatchAuditLogPruning({ olderThanDays: 365 }, createTestJobContext()),
    ).rejects.toThrow("redis down");
  });
});
