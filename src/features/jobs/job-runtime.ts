import { JobOptionsError, type JobRuntime } from "@/shared/lib/jobs";
import { readMaxEnvelopeBytes } from "./env";
import { insertOutboxRow, isOutboxWriter } from "./outbox/insert";

let cachedMaxEnvelopeBytes: number | undefined;

// WHY: "@/env" re-exports the server registry, which imports this file;
// reading the module env here keeps that import cycle out.
function maxEnvelopeBytes(): number {
  cachedMaxEnvelopeBytes ??= readMaxEnvelopeBytes();
  return cachedMaxEnvelopeBytes;
}

export const jobRuntime: JobRuntime = {
  via: "outbox",
  async enqueue(entry, { tx }) {
    if (tx !== undefined && !isOutboxWriter(tx)) {
      throw new JobOptionsError("tx must be a Prisma transaction client");
    }
    return insertOutboxRow(entry, { tx, maxEnvelopeBytes: maxEnvelopeBytes() });
  },
};
