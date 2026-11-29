import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const JOBS_FAILED_REASON_MAX_LENGTH = 500;

export const events = defineEvents({
  "jobs.failed": z.object({
    job: z.string(),
    jobId: z.string(),
    attempts: z.number().int().nonnegative(),
    reason: z.string().max(JOBS_FAILED_REASON_MAX_LENGTH),
  }),
});
