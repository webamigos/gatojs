import { JobOptionsError, type JobRuntime } from "@/shared/lib/jobs";
import { insertOutboxRow, isOutboxWriter } from "./outbox/insert";

export const jobRuntime: JobRuntime = {
  async enqueue(entry, { tx }) {
    if (tx !== undefined && !isOutboxWriter(tx)) {
      throw new JobOptionsError("tx must be a Prisma transaction client");
    }
    return insertOutboxRow(entry, { tx });
  },
};
