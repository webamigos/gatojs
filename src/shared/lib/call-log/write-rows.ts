import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { runForOrganization } from "@/shared/lib/tenant-scope";
import type { CallRow } from "./call-record";

const ROWS_PER_INSERT = 1000;

async function insertRows(
  organizationId: string,
  rows: CallRow[],
): Promise<void> {
  await runForOrganization(
    organizationId,
    "call log: rows of another request",
    () => prisma.apiCallLog.createMany({ data: rows, skipDuplicates: true }),
  );
}

function pointsToMissingRow(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2003"
  );
}

async function withoutDeletedUsers(
  rows: readonly CallRow[],
): Promise<CallRow[]> {
  const userIds = new Set(rows.flatMap(({ userId }) => userId ?? []));
  const users = await prisma.user.findMany({
    where: { id: { in: [...userIds] } },
    select: { id: true },
  });
  const existingIds = new Set(users.map(({ id }) => id));
  return rows.map((row) =>
    row.userId === null || existingIds.has(row.userId)
      ? row
      : { ...row, userId: null },
  );
}

async function insertRowsOfAnyUser(
  organizationId: string,
  rows: CallRow[],
): Promise<void> {
  try {
    await insertRows(organizationId, rows);
  } catch (error) {
    if (!pointsToMissingRow(error)) {
      throw error;
    }
    await insertRows(organizationId, await withoutDeletedUsers(rows));
  }
}

async function failedRowsOfInsert(
  organizationId: string,
  rows: CallRow[],
): Promise<readonly CallRow[]> {
  try {
    await insertRowsOfAnyUser(organizationId, rows);
    return [];
  } catch {
    // WHY: the error text can hold a value of a row or the database address, so only the
    // number of dropped rows is logged, by the buffer.
    return rows;
  }
}

export async function writeCallRows(
  rows: readonly CallRow[],
): Promise<readonly CallRow[]> {
  const failed: CallRow[] = [];
  const rowsByOrganization = Map.groupBy(rows, (row) => row.organizationId);
  for (const [organizationId, ownRows] of rowsByOrganization) {
    for (let start = 0; start < ownRows.length; start += ROWS_PER_INSERT) {
      const part = ownRows.slice(start, start + ROWS_PER_INSERT);
      failed.push(...(await failedRowsOfInsert(organizationId, part)));
    }
  }
  return failed;
}
