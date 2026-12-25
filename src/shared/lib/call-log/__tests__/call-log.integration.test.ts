import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { logged } = vi.hoisted(() => ({ logged: [] as unknown[][] }));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("@/shared/lib/logger", () => {
  const level =
    (name: string) =>
    (...line: unknown[]) => {
      logged.push([name, ...line]);
    };
  return {
    logger: {
      debug: () => undefined,
      info: level("info"),
      warn: level("warn"),
      error: level("error"),
    },
  };
});

import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { callLogSettled, flushCallLog, recordCall } from "../index";
import { writeCallRows } from "../write-rows";
import { recordOf, rowOf, rowsOf } from "./call-log.fixture";

let orgA: string;
let orgB: string;
let userId: string;

function countOf(organizationId: string): Promise<number> {
  return prisma.apiCallLog.count({ where: { organizationId } });
}

function record(organizationId: string, times: number) {
  Array.from({ length: times }).forEach(() =>
    recordCall(recordOf({ organizationId })),
  );
}

beforeEach(async () => {
  await resetDatabase();
  ({ id: userId } = await createUser({ email: "owner@example.com" }));
  ({ id: orgA } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  }));
  ({ id: orgB } = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  }));
  seenQueries.length = 0;
  logged.length = 0;
});

afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("one flush with calls of two organizations", () => {
  it("stores 3 rows of A and 2 of B with one insert for each", async () => {
    record(orgA, 2);
    record(orgB, 2);
    record(orgA, 1);
    await flushCallLog();

    expect(scopesOf("ApiCallLog.createMany")).toEqual([orgA, orgB]);
    await expect(countOf(orgA)).resolves.toBe(3);
    await expect(countOf(orgB)).resolves.toBe(2);
    expect(logged).toEqual([]);
  });

  it("keeps the rows of A and reports 2 dropped rows when B was deleted before the flush", async () => {
    record(orgB, 2);
    record(orgA, 3);
    await prisma.organization.delete({ where: { id: orgB } });
    await flushCallLog();

    await expect(countOf(orgA)).resolves.toBe(3);
    await expect(countOf(orgB)).resolves.toBe(0);
    expect(logged).toEqual([["warn", "[CALL LOG] Rows dropped", { count: 2 }]]);
  });

  it("gives up a row of a deleted organization after 4 inserts", async () => {
    record(orgB, 1);
    await prisma.organization.delete({ where: { id: orgB } });

    await expect(flushCallLog()).resolves.toBeUndefined();

    expect(scopesOf("ApiCallLog.createMany")).toEqual([orgB, orgB, orgB, orgB]);
    expect(logged).toEqual([["warn", "[CALL LOG] Rows dropped", { count: 1 }]]);
  });

  it("stores every column of the record", async () => {
    recordCall(
      recordOf({
        organizationId: orgA,
        userId,
        status: 401,
        outcome: "denied",
        reason: "expired",
        durationMs: null,
      }),
    );
    await flushCallLog();

    await expect(
      prisma.apiCallLog.findMany({ where: { organizationId: orgA } }),
    ).resolves.toEqual([
      {
        id: expect.any(String),
        organizationId: orgA,
        credentialType: "api_key",
        credentialId: "0190a000-0000-7000-8000-0000000000c1",
        userId,
        operation: "organization.read",
        method: "GET",
        status: 401,
        outcome: "denied",
        reason: "expired",
        durationMs: null,
        count: 1,
        correlationId: "0190a000-0000-7000-8000-000000000001",
        createdAt: expect.any(Date),
      },
    ]);
  });
});

describe("a call of B recorded in the scope of A", () => {
  it("is written by the timer in the scope of B, and A still cannot query B", async () => {
    await runInRequestOrganization({ organizationId: orgA }, async () => {
      recordCall(recordOf({ organizationId: orgB }));
      await callLogSettled();

      await expect(countOf(orgB)).rejects.toMatchObject({
        name: "TenantScopeError",
        model: "ApiCallLog",
        operation: "count",
      });
      await expect(countOf(orgA)).resolves.toBe(0);
    });

    expect(scopesOf("ApiCallLog.createMany")).toEqual([orgB]);
    await expect(countOf(orgB)).resolves.toBe(1);
    expect(logged).toEqual([]);
  });
});

describe("writeCallRows on Postgres", () => {
  it("stores the same rows once when they are written twice", async () => {
    const rows = rowsOf(1, 3, { organizationId: orgA });

    await expect(writeCallRows(rows)).resolves.toEqual([]);
    await expect(writeCallRows(rows)).resolves.toEqual([]);

    await expect(countOf(orgA)).resolves.toBe(3);
  });

  it("stores all 1,001 rows of one organization", async () => {
    await expect(
      writeCallRows(rowsOf(1, 1001, { organizationId: orgA })),
    ).resolves.toEqual([]);

    await expect(countOf(orgA)).resolves.toBe(1001);
  });
});

describe("a user deleted before the rows are written", () => {
  let deletedId: string;
  let otherDeletedId: string;

  function rowsWithUsers(organizationId: string) {
    return prisma.apiCallLog.findMany({
      where: { organizationId },
      select: { id: true, userId: true, count: true, operation: true },
      orderBy: { id: "asc" },
    });
  }

  beforeEach(async () => {
    ({ id: deletedId } = await createUser({ email: "gone@example.com" }));
    ({ id: otherDeletedId } = await createUser({ email: "left@example.com" }));
  });

  it("costs no row of the organization and no user of another row", async () => {
    await prisma.user.delete({ where: { id: deletedId } });
    await prisma.user.delete({ where: { id: otherDeletedId } });

    await expect(
      writeCallRows([
        rowOf(1, { organizationId: orgA, userId }),
        rowOf(2, { organizationId: orgA, userId: deletedId, count: 5 }),
        rowOf(3, { organizationId: orgA, userId: null }),
        rowOf(4, { organizationId: orgA, userId: otherDeletedId }),
        rowOf(5, { organizationId: orgA, userId }),
        rowOf(6, { organizationId: orgB, userId }),
        rowOf(7, { organizationId: orgB, userId: deletedId }),
      ]),
    ).resolves.toEqual([]);

    const operation = "organization.read";
    await expect(rowsWithUsers(orgA)).resolves.toEqual([
      {
        id: "0190a000-0000-7000-8000-000000000001",
        userId,
        count: 1,
        operation,
      },
      {
        id: "0190a000-0000-7000-8000-000000000002",
        userId: null,
        count: 5,
        operation,
      },
      {
        id: "0190a000-0000-7000-8000-000000000003",
        userId: null,
        count: 1,
        operation,
      },
      {
        id: "0190a000-0000-7000-8000-000000000004",
        userId: null,
        count: 1,
        operation,
      },
      {
        id: "0190a000-0000-7000-8000-000000000005",
        userId,
        count: 1,
        operation,
      },
    ]);
    await expect(rowsWithUsers(orgB)).resolves.toEqual([
      {
        id: "0190a000-0000-7000-8000-000000000006",
        userId,
        count: 1,
        operation,
      },
      {
        id: "0190a000-0000-7000-8000-000000000007",
        userId: null,
        count: 1,
        operation,
      },
    ]);
  });

  it("costs nothing in a flush of recorded calls, and the log stays empty", async () => {
    recordCall(recordOf({ organizationId: orgA, userId: deletedId }));
    recordCall(recordOf({ organizationId: orgA, userId }));
    await prisma.user.delete({ where: { id: deletedId } });
    await flushCallLog();

    const rows = await rowsWithUsers(orgA);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.userId)).toEqual(
      expect.arrayContaining([null, userId]),
    );
    expect(logged).toEqual([]);
  });

  it("costs no row when 1,001 rows of one organization are written", async () => {
    await prisma.user.delete({ where: { id: deletedId } });

    await expect(
      writeCallRows([
        rowOf(1, { organizationId: orgA, userId: deletedId }),
        ...rowsOf(2, 1001, { organizationId: orgA, userId }),
      ]),
    ).resolves.toEqual([]);

    await expect(countOf(orgA)).resolves.toBe(1001);
    await expect(
      prisma.apiCallLog.count({ where: { organizationId: orgA, userId } }),
    ).resolves.toBe(1000);
  });

  it("does not save the rows of a deleted organization, and says how many were lost", async () => {
    recordCall(recordOf({ organizationId: orgB, userId: deletedId }));
    recordCall(recordOf({ organizationId: orgA, userId: deletedId }));
    await prisma.user.delete({ where: { id: deletedId } });
    await prisma.organization.delete({ where: { id: orgB } });
    await flushCallLog();

    await expect(countOf(orgA)).resolves.toBe(1);
    expect(logged).toEqual([["warn", "[CALL LOG] Rows dropped", { count: 1 }]]);
  });
});

describe("removing what a row points to", () => {
  it("deletes the rows of a deleted organization and none of the other", async () => {
    await writeCallRows([
      ...rowsOf(1, 3, { organizationId: orgA }),
      ...rowsOf(4, 5, { organizationId: orgB }),
    ]);
    await prisma.organization.delete({ where: { id: orgA } });

    await expect(countOf(orgA)).resolves.toBe(0);
    await expect(countOf(orgB)).resolves.toBe(2);
  });

  it("empties the user of a row and keeps the row when the user is deleted", async () => {
    await writeCallRows(rowsOf(1, 1, { organizationId: orgA, userId }));
    await prisma.user.delete({ where: { id: userId } });

    await expect(
      prisma.apiCallLog.findMany({
        where: { organizationId: orgA },
        select: { userId: true, operation: true },
      }),
    ).resolves.toEqual([{ userId: null, operation: "organization.read" }]);
  });
});
