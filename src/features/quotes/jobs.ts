import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

// WHY: the handler loads lazily; a static import makes the registry import the scope of quotes,
// which checks its permission in the registry (cycle).
export const jobs = defineJobs({
  "quotes.expire-versions": {
    scope: "organization",
    payload: z.object({}),
    attempts: 5,
    backoff: { type: "exponential", delayMs: 60_000 },
    run: async (payload, ctx) => {
      const { expireVersions } = await import("./services/expire-versions");
      return expireVersions(payload, ctx);
    },
  },
});

export const schedules = defineSchedules({
  "quotes.expire-versions-daily": {
    job: "quotes.expire-versions",
    cron: "30 4 * * *",
    timezone: "organization",
    enabledByDefault: true,
  },
});
