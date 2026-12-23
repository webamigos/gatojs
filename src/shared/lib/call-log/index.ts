import { newId } from "@/shared/lib/ids";
import { createCallLogBuffer } from "./buffer";
import type { CallRecord, CallRow } from "./call-record";
import { createHourlyCleanup } from "./cleanup";
import { warnAboutDroppedRows } from "./dropped-rows";
import { endsWithin } from "./ends-within";
import { createRefusalMerger } from "./merge-refusals";
import { sharedCallLog, type CallLog } from "./shared-call-log";
import { writeCallRows } from "./write-rows";

export type { CallRecord } from "./call-record";

const MERGED_SUMS_CHECK_MS = 1000;
const MAX_SETTLE_MS = 2000;

function createCallLog(): CallLog {
  const refusals = createRefusalMerger();
  const cleanUpHourly = createHourlyCleanup();
  const buffer = createCallLogBuffer({
    write: async (rows) => {
      const failed = await writeCallRows(rows);
      void cleanUpHourly();
      return failed;
    },
    schedule: (run, ms) => {
      setTimeout(run, ms).unref();
    },
    onDropped: warnAboutDroppedRows,
  });
  setInterval(() => {
    refusals.due().forEach((sum) => buffer.add(sum));
  }, MERGED_SUMS_CHECK_MS).unref();
  return { buffer, refusals };
}

function callLog(): CallLog {
  return sharedCallLog(createCallLog);
}

// WHY: the fields are listed one by one, so an extra field on a record, such as a key or
// a URL, cannot reach the table.
function rowOfRecord(record: CallRecord): CallRow {
  return {
    id: newId(),
    organizationId: record.organizationId,
    credentialType: record.credentialType,
    credentialId: record.credentialId,
    userId: record.userId,
    operation: record.operation,
    method: record.method,
    status: record.status,
    outcome: record.outcome,
    reason: record.reason,
    durationMs: record.durationMs,
    count: 1,
    correlationId: record.correlationId,
    createdAt: new Date(),
  };
}

export function recordCall(record: CallRecord): void {
  const { buffer, refusals } = callLog();
  const row = rowOfRecord(record);
  const rowToWrite = record.refusal ? refusals.accept(row) : row;
  if (rowToWrite !== null) {
    buffer.add(rowToWrite);
  }
}

export async function callLogSettled(): Promise<void> {
  await endsWithin(callLog().buffer.settled(), MAX_SETTLE_MS);
}

export function flushCallLog(): Promise<void> {
  return callLog().buffer.flush();
}
