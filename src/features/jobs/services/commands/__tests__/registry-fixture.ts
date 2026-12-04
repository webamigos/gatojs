import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

const jobs = defineJobs({
  "jobs.fixture-system": {
    scope: "system",
    payload: z.object({ keepDays: z.number() }),
    run: () => undefined,
  },
  "jobs.fixture-org": {
    scope: "organization",
    payload: z.object({}),
    run: () => undefined,
  },
});

const schedules = defineSchedules({
  "jobs.fixture-on": {
    job: "jobs.fixture-system",
    cron: "0 3 * * *",
    enabledByDefault: true,
    settings: z.object({ keepDays: z.number() }),
    defaultSettings: { keepDays: 7 },
  },
  "jobs.fixture-off": {
    job: "jobs.fixture-system",
    cron: "0 3 * * *",
    enabledByDefault: false,
    settings: z.object({ keepDays: z.number() }),
    defaultSettings: { keepDays: 7 },
  },
  "jobs.fixture-config-off": {
    job: "jobs.fixture-system",
    cron: "0 3 * * *",
    enabledByDefault: true,
    settings: z.object({ keepDays: z.number() }),
    defaultSettings: { keepDays: 7 },
  },
  "jobs.fixture-org-daily": {
    job: "jobs.fixture-org",
    cron: "0 9 * * *",
    timezone: "organization",
    enabledByDefault: true,
  },
});

export const fixtureRegistry = {
  gatoConfig: {
    modules: {
      jobs: { schedules: { "jobs.fixture-config-off": { enabled: false } } },
    },
  },
  modules: [{ key: "jobs" }],
  moduleJobs: [{ module: "jobs", value: jobs }],
  moduleSchedules: [{ module: "jobs", value: schedules }],
  moduleSubscribers: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSetups: [],
  moduleEnvSchemas: [],
  auditSinks: [],
  authPlugins: [],
  jobRuntimes: [],
};
