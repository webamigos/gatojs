// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, enqueueJob } = vi.hoisted(() => ({
  findMany: vi.fn(),
  enqueueJob: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findMany } },
}));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob }));

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { dispatchAuditLogPruning } from "../jobs/dispatch-audit-log-pruning";

beforeEach(() => {
  findMany.mockReset();
  enqueueJob.mockReset();
  enqueueJob.mockResolvedValue({ outboxId: "outbox-1", duplicate: false });
});

describe("dispatchAuditLogPruning", () => {
  it("lists organization ids oldest first", async () => {
    findMany.mockResolvedValue([]);

    await dispatchAuditLogPruning(
      { olderThanDays: 30 },
      createTestJobContext(),
    );

    expect(findMany).toHaveBeenCalledWith({
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
  });

  it("enqueues audit-logs.prune for each organization in order, then audit-logs.prune-accounts once", async () => {
    findMany.mockResolvedValue([{ id: "org-a" }, { id: "org-b" }]);

    await dispatchAuditLogPruning(
      { olderThanDays: 365 },
      createTestJobContext(),
    );

    expect(enqueueJob.mock.calls).toEqual([
      [
        { organizationId: "org-a", actorUserId: null, serviceMode: false },
        "audit-logs.prune",
        { olderThanDays: 365 },
      ],
      [
        { organizationId: "org-b", actorUserId: null, serviceMode: false },
        "audit-logs.prune",
        { olderThanDays: 365 },
      ],
      [
        { organizationId: null, actorUserId: null, serviceMode: false },
        "audit-logs.prune-accounts",
        { olderThanDays: 365 },
      ],
    ]);
  });

  it("still enqueues audit-logs.prune-accounts without organizations", async () => {
    findMany.mockResolvedValue([]);

    await dispatchAuditLogPruning(
      { olderThanDays: 30 },
      createTestJobContext(),
    );

    expect(enqueueJob.mock.calls).toEqual([
      [
        { organizationId: null, actorUserId: null, serviceMode: false },
        "audit-logs.prune-accounts",
        { olderThanDays: 30 },
      ],
    ]);
  });

  it("rejects and enqueues nothing when the signal is already aborted", async () => {
    findMany.mockResolvedValue([{ id: "org-a" }]);
    const controller = new AbortController();
    controller.abort();
    const ctx = { ...createTestJobContext(), signal: controller.signal };

    await expect(
      dispatchAuditLogPruning({ olderThanDays: 30 }, ctx),
    ).rejects.toThrow();

    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it("stops before the next organization when the signal aborts mid-way", async () => {
    findMany.mockResolvedValue([{ id: "org-a" }, { id: "org-b" }]);
    const controller = new AbortController();
    enqueueJob.mockImplementationOnce(async () => {
      controller.abort();
      return { outboxId: "outbox-1", duplicate: false };
    });
    const ctx = { ...createTestJobContext(), signal: controller.signal };

    await expect(
      dispatchAuditLogPruning({ olderThanDays: 30 }, ctx),
    ).rejects.toThrow();

    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });

  it("rejects when enqueueing audit-logs.prune-accounts fails, so the dispatch is retried", async () => {
    findMany.mockResolvedValue([]);
    enqueueJob.mockRejectedValueOnce(new Error("redis down"));

    await expect(
      dispatchAuditLogPruning({ olderThanDays: 30 }, createTestJobContext()),
    ).rejects.toThrow("redis down");
  });

  it("rejects when listing organizations fails", async () => {
    findMany.mockRejectedValue(new Error("db down"));

    await expect(
      dispatchAuditLogPruning({ olderThanDays: 30 }, createTestJobContext()),
    ).rejects.toThrow("db down");
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
