import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";
import { pruneDispatchedOutbox } from "./outbox/prune";

export const jobs = defineJobs({
  "jobs.outbox-prune": {
    scope: "system",
    payload: z.object({}),
    attempts: 3,
    globalConcurrency: 1,
    run: () => pruneDispatchedOutbox({ now: new Date() }),
  },
});

export const schedules = defineSchedules({
  "jobs.outbox-prune-daily": {
    job: "jobs.outbox-prune",
    cron: "15 4 * * *",
    enabledByDefault: true,
  },
});
