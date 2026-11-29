import { JobOptionsError, type JobRuntime } from "@/shared/lib/jobs";
import { readJobsEnv } from "./env";
import { insertOutboxRow, isOutboxWriter } from "./outbox/insert";

let cachedMaxEnvelopeBytes: number | undefined;

// WHY: "@/env" re-exports the server registry, which imports this file;
// reading the module env here keeps that import cycle out.
function maxEnvelopeBytes(): number {
  cachedMaxEnvelopeBytes ??= readJobsEnv().JOBS_MAX_ENVELOPE_BYTES;
  return cachedMaxEnvelopeBytes;
}

export const jobRuntime: JobRuntime = {
  async enqueue(entry, { tx }) {
    if (tx !== undefined && !isOutboxWriter(tx)) {
      throw new JobOptionsError("tx must be a Prisma transaction client");
    }
    return insertOutboxRow(entry, { tx, maxEnvelopeBytes: maxEnvelopeBytes() });
  },
};
