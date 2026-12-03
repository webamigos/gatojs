// @vitest-environment node
import { test } from "@fast-check/vitest";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Row {
  id: string;
  organizationId: string;
  createdAt: Date;
}

const { store, findMany, deleteMany, trackAudit } = vi.hoisted(() => {
  const store = { rows: [] as Row[] };
  const findMany = vi.fn();
  const deleteMany = vi.fn();
  const trackAudit = vi.fn();
  return { store, findMany, deleteMany, trackAudit };
});

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { auditLog: { findMany, deleteMany } },
}));
vi.mock("@/shared/lib/audit", () => ({ trackAudit }));

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { pruneAuditLogs } from "../jobs/prune-audit-logs";

interface FindWhere {
  organizationId: string;
  createdAt: { lt?: Date; lte?: Date };
}

interface FindArgs {
  where: FindWhere;
  select: { id: true };
  orderBy: { createdAt: "asc" };
  take: number;
}

interface DeleteArgs {
  where: { organizationId: string; id: { in: string[] } };
}

const ORG_A = "org-a";
const ORG_B = "org-b";
const ENQUEUED_AT = new Date("2026-11-28T10:00:00.000Z");

function installFakeDatabase(): void {
  findMany.mockImplementation(async (args: FindArgs) => {
    const { organizationId, createdAt } = args.where;
    return store.rows
      .filter((row) => row.organizationId === organizationId)
      .filter((row) => {
        if (createdAt.lt !== undefined) {
          return row.createdAt.getTime() < createdAt.lt.getTime();
        }
        if (createdAt.lte !== undefined) {
          return row.createdAt.getTime() <= createdAt.lte.getTime();
        }
        return true;
      })
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, args.take)
      .map((row) => ({ id: row.id }));
  });
  deleteMany.mockImplementation(async (args: DeleteArgs) => {
    const { organizationId, id } = args.where;
    const before = store.rows.length;
    store.rows = store.rows.filter(
      (row) =>
        !(row.organizationId === organizationId && id.in.includes(row.id)),
    );
    return { count: before - store.rows.length };
  });
}

function seed(
  organizationId: string,
  count: number,
  createdAt = new Date("2020-01-01T00:00:00.000Z"),
  idPrefix = organizationId,
): void {
  for (let index = 0; index < count; index += 1) {
    store.rows.push({
      id: `${idPrefix}-${store.rows.length}`,
      organizationId,
      createdAt: new Date(createdAt.getTime() + index),
    });
  }
}

function context(
  overrides: {
    organizationId?: string;
    enqueuedAt?: Date;
    signal?: AbortSignal;
  } = {},
) {
  const base = createTestJobContext({
    organizationId: overrides.organizationId ?? ORG_A,
    enqueuedAt: overrides.enqueuedAt ?? ENQUEUED_AT,
  });
  if (overrides.signal === undefined) {
    return base;
  }
  return { ...base, signal: overrides.signal };
}

function rowsOf(organizationId: string): number {
  return store.rows.filter((row) => row.organizationId === organizationId)
    .length;
}

function auditEvents(): Record<string, unknown>[] {
  return trackAudit.mock.calls.map(
    (call) => call[0] as Record<string, unknown>,
  );
}

beforeEach(() => {
  store.rows = [];
  findMany.mockReset();
  deleteMany.mockReset();
  trackAudit.mockReset();
  trackAudit.mockResolvedValue(undefined);
  installFakeDatabase();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("pruneAuditLogs cutoff", () => {
  it("queries rows strictly older than midnight UTC of enqueuedAt minus olderThanDays", async () => {
    seed(ORG_A, 1);

    await pruneAuditLogs(365, context());

    const args = findMany.mock.calls[0]?.[0] as FindArgs;
    expect(args.where).toEqual({
      organizationId: ORG_A,
      createdAt: { lt: new Date("2025-11-28T00:00:00.000Z") },
    });
  });

  it("requests batches of 5000 ids ordered by createdAt ascending", async () => {
    seed(ORG_A, 1);

    await pruneAuditLogs(365, context());

    const args = findMany.mock.calls[0]?.[0] as FindArgs;
    expect(args.select).toEqual({ id: true });
    expect(args.orderBy).toEqual({ createdAt: "asc" });
    expect(args.take).toBe(5000);
  });

  it("deletes a row one second before the cutoff and keeps a row exactly at it", async () => {
    store.rows.push(
      {
        id: "old",
        organizationId: ORG_A,
        createdAt: new Date("2025-11-27T23:59:59.000Z"),
      },
      {
        id: "boundary",
        organizationId: ORG_A,
        createdAt: new Date("2025-11-28T00:00:00.000Z"),
      },
    );

    await pruneAuditLogs(365, context());

    expect(store.rows.map((row) => row.id)).toEqual(["boundary"]);
  });

  it("keeps the row at the cutoff even when it is the only row", async () => {
    store.rows.push({
      id: "boundary",
      organizationId: ORG_A,
      createdAt: new Date("2025-11-28T00:00:00.000Z"),
    });

    await pruneAuditLogs(365, context());

    expect(rowsOf(ORG_A)).toBe(1);
    expect(trackAudit).not.toHaveBeenCalled();
  });

  it("uses the same cutoff late in the day", async () => {
    seed(ORG_A, 1);

    await pruneAuditLogs(
      365,
      context({ enqueuedAt: new Date("2026-11-28T23:59:59.999Z") }),
    );

    const args = findMany.mock.calls[0]?.[0] as FindArgs;
    expect(args.where.createdAt).toEqual({
      lt: new Date("2025-11-28T00:00:00.000Z"),
    });
  });

  it.each([
    [1, "2026-11-27T00:00:00.000Z"],
    [3650, "2016-11-30T00:00:00.000Z"],
  ])("subtracts %i days", async (days, expected) => {
    seed(ORG_A, 1);

    await pruneAuditLogs(days, context());

    const args = findMany.mock.calls[0]?.[0] as FindArgs;
    expect(args.where.createdAt).toEqual({ lt: new Date(expected) });
  });

  it("crosses a leap day", async () => {
    seed(ORG_A, 1);

    await pruneAuditLogs(
      1,
      context({ enqueuedAt: new Date("2024-03-01T01:00:00.000Z") }),
    );

    const args = findMany.mock.calls[0]?.[0] as FindArgs;
    expect(args.where.createdAt).toEqual({
      lt: new Date("2024-02-29T00:00:00.000Z"),
    });
  });

  it("uses the first attempt's cutoff when the clock moved a day before the retry", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T10:00:00.000Z"));
    store.rows.push(
      {
        id: "between-cutoffs",
        organizationId: ORG_A,
        createdAt: new Date("2025-11-28T12:00:00.000Z"),
      },
      {
        id: "old",
        organizationId: ORG_A,
        createdAt: new Date("2025-11-27T12:00:00.000Z"),
      },
    );

    await pruneAuditLogs(365, context());

    expect(store.rows.map((row) => row.id)).toEqual(["between-cutoffs"]);
    const args = findMany.mock.calls[0]?.[0] as FindArgs;
    expect(args.where.createdAt).toEqual({
      lt: new Date("2025-11-28T00:00:00.000Z"),
    });
  });

  test.prop([
    fc.date({
      min: new Date("2000-01-01T00:00:00.000Z"),
      max: new Date("2100-01-01T00:00:00.000Z"),
      noInvalidDate: true,
    }),
    fc.integer({ min: 1, max: 3650 }),
  ])(
    "cutoff is a UTC midnight within one day below enqueuedAt minus the days",
    async (enqueuedAt, days) => {
      findMany.mockClear();
      store.rows = [];
      seed(ORG_A, 1);

      await pruneAuditLogs(days, context({ enqueuedAt }));

      const args = findMany.mock.calls[0]?.[0] as FindArgs;
      const cutoff = args.where.createdAt.lt as Date;
      expect(cutoff.getTime() % 86_400_000).toBe(0);
      const distance = enqueuedAt.getTime() - cutoff.getTime();
      expect(distance).toBeGreaterThanOrEqual(days * 86_400_000);
      expect(distance).toBeLessThan((days + 1) * 86_400_000);
    },
  );
});

describe("pruneAuditLogs batching", () => {
  it("deletes 12001 old rows in three batches", async () => {
    seed(ORG_A, 12_001);

    await pruneAuditLogs(365, context());

    expect(rowsOf(ORG_A)).toBe(0);
    expect(findMany).toHaveBeenCalledTimes(3);
    const batchSizes = deleteMany.mock.calls.map(
      (call) => (call[0] as DeleteArgs).where.id.in.length,
    );
    expect(batchSizes).toEqual([5000, 5000, 2001]);
  });

  it("asks for a further batch after a full batch of exactly 5000", async () => {
    seed(ORG_A, 5000);

    await pruneAuditLogs(365, context());

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(rowsOf(ORG_A)).toBe(0);
    expect(auditEvents()[0]?.newData).toMatchObject({ deleted: 5000 });
  });

  it("stops after one batch of 4999", async () => {
    seed(ORG_A, 4999);

    await pruneAuditLogs(365, context());

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(rowsOf(ORG_A)).toBe(0);
  });

  it("scopes every delete to the organization and the selected ids", async () => {
    seed(ORG_A, 3);

    await pruneAuditLogs(365, context());

    const args = deleteMany.mock.calls[0]?.[0] as DeleteArgs;
    expect(args.where.organizationId).toBe(ORG_A);
    expect(args.where.id.in).toEqual(["org-a-0", "org-a-1", "org-a-2"]);
  });

  it("leaves another organization's old rows alone", async () => {
    seed(ORG_A, 3);
    seed(ORG_B, 4);

    await pruneAuditLogs(365, context({ organizationId: ORG_A }));

    expect(rowsOf(ORG_A)).toBe(0);
    expect(rowsOf(ORG_B)).toBe(4);
  });

  it("stops between batches when the signal aborts", async () => {
    const controller = new AbortController();
    seed(ORG_A, 12_001);
    deleteMany.mockImplementationOnce(async (args: DeleteArgs) => {
      controller.abort();
      const ids = new Set(args.where.id.in);
      store.rows = store.rows.filter((row) => !ids.has(row.id));
      return { count: ids.size };
    });

    await pruneAuditLogs(365, context({ signal: controller.signal }));

    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(rowsOf(ORG_A)).toBe(7001);
    expect(auditEvents()[0]?.newData).toMatchObject({ deleted: 5000 });
  });
});

describe("pruneAuditLogs audit row", () => {
  it("writes exactly one SYSTEM audit row with the totals", async () => {
    seed(ORG_A, 12_001);

    await pruneAuditLogs(365, context());

    expect(trackAudit).toHaveBeenCalledTimes(1);
    expect(auditEvents()[0]).toMatchObject({
      organizationId: ORG_A,
      actorUserId: null,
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

  it("writes the audit row only after the rows are deleted", async () => {
    seed(ORG_A, 2);
    const order: string[] = [];
    deleteMany.mockImplementationOnce(async () => {
      order.push("delete");
      store.rows = [];
      return { count: 2 };
    });
    trackAudit.mockImplementation(async () => {
      order.push("audit");
    });

    await pruneAuditLogs(365, context());

    expect(order).toEqual(["delete", "audit"]);
  });

  it("writes no audit row when nothing is old enough", async () => {
    seed(ORG_A, 2, new Date("2026-11-01T00:00:00.000Z"));

    await pruneAuditLogs(365, context());

    expect(rowsOf(ORG_A)).toBe(2);
    expect(trackAudit).not.toHaveBeenCalled();
  });

  it("writes no audit row for an empty log", async () => {
    await pruneAuditLogs(365, context());

    expect(trackAudit).not.toHaveBeenCalled();
  });

  it("writes no audit row for an organization whose rows are all recent while another has old ones", async () => {
    seed(ORG_B, 5);

    await pruneAuditLogs(365, context({ organizationId: ORG_A }));

    expect(trackAudit).not.toHaveBeenCalled();
    expect(rowsOf(ORG_B)).toBe(5);
  });
});

describe("pruneAuditLogs failures", () => {
  it("rejects and writes no audit row when a delete fails", async () => {
    seed(ORG_A, 3);
    deleteMany.mockRejectedValueOnce(new Error("db down"));

    await expect(pruneAuditLogs(365, context())).rejects.toThrow("db down");

    expect(trackAudit).not.toHaveBeenCalled();
  });

  it("rejects when reading a batch fails", async () => {
    findMany.mockRejectedValueOnce(new Error("db down"));

    await expect(pruneAuditLogs(365, context())).rejects.toThrow("db down");

    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe("pruneAuditLogs guards", () => {
  it("does not call deleteMany when the first batch selects no rows", async () => {
    await pruneAuditLogs(365, context());

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("rejects a system job context without touching the database", async () => {
    const systemContext = createTestJobContext({ enqueuedAt: ENQUEUED_AT });

    await expect(pruneAuditLogs(365, systemContext)).rejects.toThrow(
      "audit-logs.prune needs an organization job context",
    );

    expect(findMany).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
    expect(trackAudit).not.toHaveBeenCalled();
  });
});
