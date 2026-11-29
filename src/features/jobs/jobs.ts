import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";
import { readJobsEnv } from "./env";
import { pruneDispatchedOutbox } from "./outbox/prune";
import { consumerConnection } from "./runtime/connection";
import { purgeOrganizationJobs } from "./runtime/purge-organization";

export const jobs = defineJobs({
  "jobs.outbox-prune": {
    scope: "system",
    payload: z.object({}),
    attempts: 3,
    globalConcurrency: 1,
    run: () => pruneDispatchedOutbox({ now: new Date() }),
  },
  "jobs.purge-organization": {
    scope: "system",
    payload: z.object({ removedOrganizationId: z.string().min(1) }),
    attempts: 5,
    run: ({ removedOrganizationId }) => {
      const env = readJobsEnv();
      return purgeOrganizationJobs({
        connection: consumerConnection(env),
        prefix: env.JOBS_PREFIX,
        organizationId: removedOrganizationId,
      });
    },
  },
});

export const schedules = defineSchedules({
  "jobs.outbox-prune-daily": {
    job: "jobs.outbox-prune",
    cron: "15 4 * * *",
    enabledByDefault: true,
  },
});
