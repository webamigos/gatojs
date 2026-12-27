import { z } from "zod";

export const retryJobInputSchema = z.object({
  job: z.string().min(1),
  jobId: z.string().min(1),
});

export const runNowInputSchema = z.object({
  scheduleId: z.string().min(1),
  shownOrganizationId: z.string().min(1).optional().catch(undefined),
});
