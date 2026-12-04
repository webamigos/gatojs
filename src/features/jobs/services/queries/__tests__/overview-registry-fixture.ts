import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

const jobs = defineJobs({
  "jobs.fixture-org-report": {
    scope: "organization",
    payload: z.object({}),
    run: () => undefined,
  },
});

const schedules = defineSchedules({
  "jobs.fixture-org-report-daily": {
    job: "jobs.fixture-org-report",
    cron: "0 9 * * *",
    timezone: "organization",
    enabledByDefault: true,
  },
  "jobs.fixture-tokyo": {
    job: "jobs.outbox-prune",
    cron: "0 9 * * *",
    timezone: "Asia/Tokyo",
    enabledByDefault: true,
  },
  "jobs.fixture-off": {
    job: "jobs.outbox-prune",
    cron: "30 2 * * *",
    enabledByDefault: false,
  },
});

export const fixtureJobsEntry = { module: "jobs", value: jobs };
export const fixtureSchedulesEntry = { module: "jobs", value: schedules };
