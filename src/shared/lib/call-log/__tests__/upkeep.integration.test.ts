import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { seenQueries } from "@/test/integration/query-scopes";
import { cleanUpCallLog } from "../cleanup";
import { recordCall } from "../index";
import { flushCallLogOnShutdown } from "../shutdown";
import { writeCallRows } from "../write-rows";
import { recordOf, rowOf, rowsOf } from "./call-log.fixture";

const NOW = new Date("2027-02-15T12:00:00.000Z");
const JUST_EXPIRED = new Date("2027-01-16T11:59:59.999Z");
const JUST_KEPT = new Date("2027-01-16T12:00:00.000Z");

let orgA: string;
let orgB: string;

function timesOf(organizationId: string): Promise<{ createdAt: Date }[]> {
  return prisma.apiCallLog.findMany({
    where: { organizationId },
    select: { createdAt: true },
  });
}

function deletesSeen(): number {
  return seenQueries.filter(({ query }) => query === "ApiCallLog.deleteMany")
    .length;
}

beforeEach(async () => {
  await resetDatabase();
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
});

afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("cleanUpCallLog on Postgres", () => {
  beforeEach(async () => {
    await writeCallRows([
      rowOf(1, { organizationId: orgA, createdAt: JUST_EXPIRED }),
      rowOf(2, { organizationId: orgA, createdAt: JUST_KEPT }),
      rowOf(3, { organizationId: orgB, createdAt: JUST_EXPIRED }),
      rowOf(4, { organizationId: orgB, createdAt: JUST_KEPT }),
    ]);
  });

  it("deletes the rows of A and B past 30 days and keeps those of exactly 30 days", async () => {
    await expect(cleanUpCallLog({ now: NOW, retentionDays: 30 })).resolves.toBe(
      2,
    );

    await expect(timesOf(orgA)).resolves.toEqual([{ createdAt: JUST_KEPT }]);
    await expect(timesOf(orgB)).resolves.toEqual([{ createdAt: JUST_KEPT }]);
  });

  it("does the same in the scope of a request of A, and A still cannot query B", async () => {
    await runInRequestOrganization({ organizationId: orgA }, async () => {
      await expect(
        cleanUpCallLog({ now: NOW, retentionDays: 30 }),
      ).resolves.toBe(2);
      await expect(timesOf(orgB)).rejects.toMatchObject({
        name: "TenantScopeError",
      });
    });

    await expect(timesOf(orgB)).resolves.toEqual([{ createdAt: JUST_KEPT }]);
  });

  it("deletes 12,000 old rows in three batches", async () => {
    await writeCallRows(
      rowsOf(10, 12_007, { organizationId: orgA, createdAt: JUST_EXPIRED }),
    );

    await expect(cleanUpCallLog({ now: NOW, retentionDays: 30 })).resolves.toBe(
      12_000,
    );
    expect(deletesSeen()).toBe(3);
    await expect(timesOf(orgA)).resolves.toEqual([{ createdAt: JUST_KEPT }]);
    await expect(timesOf(orgB)).resolves.toEqual([{ createdAt: JUST_KEPT }]);
  });
});

describe("the call log of a running process", () => {
  it("stores refusals of A and B as first and merged rows, and a flush in the scope of A cleans up B", async () => {
    await writeCallRows([
      rowOf(1, {
        organizationId: orgB,
        operation: "expired",
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
      }),
    ]);
    await runInRequestOrganization({ organizationId: orgA }, async () => {
      Array.from({ length: 1000 }).forEach(() =>
        recordCall(
          recordOf({
            organizationId: orgA,
            outcome: "rate_limited",
            refusal: true,
          }),
        ),
      );
      Array.from({ length: 3 }).forEach(() =>
        recordCall(
          recordOf({
            organizationId: orgB,
            credentialId: "0190a000-0000-7000-8000-0000000000c2",
            outcome: "denied",
            reason: "revoked",
            refusal: true,
          }),
        ),
      );
      await flushCallLogOnShutdown(10_000);
    });

    const select = { outcome: true, reason: true, count: true };
    await expect(
      prisma.apiCallLog.findMany({
        where: { organizationId: orgA },
        select,
        orderBy: { count: "asc" },
      }),
    ).resolves.toEqual([
      { outcome: "rate_limited", reason: null, count: 1 },
      { outcome: "rate_limited", reason: null, count: 999 },
    ]);
    await vi.waitFor(
      async () => {
        await expect(
          prisma.apiCallLog.findMany({
            where: { organizationId: orgB },
            select,
            orderBy: { count: "asc" },
          }),
        ).resolves.toEqual([
          { outcome: "denied", reason: "revoked", count: 1 },
          { outcome: "denied", reason: "revoked", count: 2 },
        ]);
      },
      { timeout: 5000 },
    );
  });
});
