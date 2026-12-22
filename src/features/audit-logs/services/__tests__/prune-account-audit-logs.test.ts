// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

interface Row {
  id: string;
  createdAt: Date;
}

interface Where {
  createdAt?: { lt?: Date; lte?: Date };
  id?: { in: string[] };
}

const { store, findMany, deleteMany, organizationTable, accountCreate, log } =
  vi.hoisted(() => ({
    store: { rows: [] as Row[] },
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    accountCreate: vi.fn(),
    organizationTable: {
      create: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    accountAuditLog: { findMany, deleteMany, create: accountCreate },
    auditLog: organizationTable,
  },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: log }));

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { pruneAccountAuditLogs } from "../jobs/prune-account-audit-logs";

const ENQUEUED_AT = new Date("2027-01-10T10:00:00.000Z");

function matches(row: Row, where: Where = {}): boolean {
  const { lt, lte } = where.createdAt ?? {};
  return (
    (lt === undefined || row.createdAt < lt) &&
    (lte === undefined || row.createdAt <= lte) &&
    (where.id === undefined || where.id.in.includes(row.id))
  );
}

function seed(id: string, createdAt: string): void {
  store.rows.push({ id, createdAt: new Date(createdAt) });
}

function seedMany(count: number): void {
  const start = new Date("2020-01-01T00:00:00.000Z").getTime();
  store.rows = Array.from({ length: count }, (_, index) => ({
    id: `row-${index}`,
    createdAt: new Date(start + index),
  }));
}

function remainingIds(): string[] {
  return store.rows.map((row) => row.id);
}

beforeEach(() => {
  vi.resetAllMocks();
  store.rows = [];
  findMany.mockImplementation(async (args: { where?: Where; take?: number }) =>
    store.rows
      .filter((row) => matches(row, args.where))
      .slice(0, args.take)
      .map((row) => ({ id: row.id })),
  );
  deleteMany.mockImplementation(async (args: { where?: Where }) => {
    const kept = store.rows.filter((row) => !matches(row, args.where));
    const count = store.rows.length - kept.length;
    store.rows = kept;
    return { count };
  });
});

describe("pruneAccountAuditLogs", () => {
  it("deletes rows from before the UTC midnight 365 days back and keeps the rest", async () => {
    seed("day-before", "2026-01-09T00:00:00.000Z");
    seed("last-millisecond", "2026-01-09T23:59:59.999Z");
    seed("at-cutoff", "2026-01-10T00:00:00.000Z");
    seed("second-after", "2026-01-10T00:00:01.000Z");
    seed("recent", "2027-01-09T00:00:00.000Z");

    await pruneAccountAuditLogs(
      365,
      createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
    );

    expect(remainingIds()).toEqual(["at-cutoff", "second-after", "recent"]);
  });

  it("honours a shorter retention", async () => {
    seed("old", "2027-01-08T23:59:59.999Z");
    seed("kept", "2027-01-09T00:00:00.000Z");

    await pruneAccountAuditLogs(
      1,
      createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
    );

    expect(remainingIds()).toEqual(["kept"]);
  });

  it.each([1, 4999, 5000, 5001, 12_001])(
    "deletes all of %i old rows",
    async (count) => {
      seedMany(count);

      await pruneAccountAuditLogs(
        365,
        createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
      );

      expect(store.rows).toHaveLength(0);
    },
  );

  it("logs the deleted count and writes no audit row", async () => {
    seedMany(12_001);

    await pruneAccountAuditLogs(
      365,
      createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
    );

    expect(log.info).toHaveBeenCalledExactlyOnceWith(
      "Pruned account audit rows",
      { deleted: 12_001 },
    );
    expect(accountCreate).not.toHaveBeenCalled();
    expect(organizationTable.create).not.toHaveBeenCalled();
  });

  it("reads only the ids of the rows, in every batch", async () => {
    seedMany(5001);

    await pruneAccountAuditLogs(
      365,
      createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
    );

    expect(findMany.mock.calls.map(([args]) => args.select)).toStrictEqual([
      { id: true },
      { id: true },
    ]);
  });

  it("never reads or deletes organization audit rows", async () => {
    seedMany(3);

    await pruneAccountAuditLogs(
      365,
      createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
    );

    expect(organizationTable.findMany).not.toHaveBeenCalled();
    expect(organizationTable.deleteMany).not.toHaveBeenCalled();
  });

  it("rejects and deletes nothing when the job is already aborted", async () => {
    seedMany(3);
    const ctx = {
      ...createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
      signal: AbortSignal.abort(new Error("worker stopping")),
    };

    await expect(pruneAccountAuditLogs(365, ctx)).rejects.toThrow(
      "worker stopping",
    );

    expect(store.rows).toHaveLength(3);
    expect(log.info).not.toHaveBeenCalled();
  });

  it("rejects between batches when the job is aborted during a delete", async () => {
    seedMany(5001);
    const controller = new AbortController();
    deleteMany.mockImplementationOnce(async (args: { where?: Where }) => {
      store.rows = store.rows.filter((row) => !matches(row, args.where));
      controller.abort(new Error("worker stopping"));
      return { count: 5000 };
    });

    await expect(
      pruneAccountAuditLogs(365, {
        ...createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
        signal: controller.signal,
      }),
    ).rejects.toThrow("worker stopping");

    expect(remainingIds()).toEqual(["row-5000"]);
    expect(log.info).not.toHaveBeenCalled();
  });

  it("rejects when the delete fails, so the job is retried", async () => {
    seedMany(3);
    deleteMany.mockRejectedValueOnce(new Error("db down"));

    await expect(
      pruneAccountAuditLogs(
        365,
        createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
      ),
    ).rejects.toThrow("db down");
  });
});
