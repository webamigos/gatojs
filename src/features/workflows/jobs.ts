import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

// WHY: the handler loads lazily; a static import makes the registry import @/env and the mail
// code, which import the registry back (cycle).
export const jobs = defineJobs({
  "workflows.waiting-digest": {
    scope: "organization",
    payload: z.object({}),
    attempts: 5,
    backoff: { type: "exponential", delayMs: 60_000 },
    run: async (payload, ctx) => {
      const { sendWaitingDigests } =
        await import("./services/jobs/send-waiting-digests");
      return sendWaitingDigests(payload, ctx);
    },
  },
});

export const schedules = defineSchedules({
  "workflows.waiting-digest-daily": {
    job: "workflows.waiting-digest",
    cron: "0 8 * * 1-5",
    timezone: "organization",
    enabledByDefault: false,
  },
});
