import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

export const jobs = defineJobs({
  "inquiries.prune": {
    scope: "organization",
    payload: z.object({}),
    attempts: 5,
    backoff: { type: "exponential", delayMs: 60_000 },
    run: async (payload, ctx) => {
      const { pruneInquiries } = await import("./services/prune-inquiries");
      return pruneInquiries(payload, ctx);
    },
  },
});

export const schedules = defineSchedules({
  "inquiries.prune-daily": {
    job: "inquiries.prune",
    cron: "45 4 * * *",
    timezone: "organization",
    enabledByDefault: true,
  },
});
