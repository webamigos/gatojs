import { prisma } from "@/shared/lib/prisma";
import { runForOrganization } from "@/shared/lib/tenant-scope";
import type { CallRow } from "./call-record";

const ROWS_PER_INSERT = 1000;

async function failedRowsOfInsert(
  organizationId: string,
  rows: CallRow[],
): Promise<readonly CallRow[]> {
  try {
    await runForOrganization(
      organizationId,
      "call log: rows of another request",
      () => prisma.apiCallLog.createMany({ data: rows, skipDuplicates: true }),
    );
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
