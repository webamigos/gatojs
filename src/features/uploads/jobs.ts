import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";
import { deleteOrphanedUploads } from "./services/jobs/delete-orphaned-uploads";
import { dispatchOrphanCleanup } from "./services/jobs/dispatch-orphan-cleanup";

const orphanSettings = z.object({
  graceHours: z.number().int().min(1).max(8760),
  maxObjectsPerRun: z.number().int().min(1),
  maxOrganizationsPerRun: z.number().int().min(1),
  purgeDeletedOrganizations: z.boolean(),
});

const orphanPayload = z.object({
  graceHours: z.number().int().min(1).max(8760),
  maxObjectsPerRun: z.number().int().min(1),
});

export const jobs = defineJobs({
  "uploads.orphans": {
    scope: "organization",
    payload: orphanPayload,
    attempts: 3,
    globalConcurrency: 1,
    run: (payload, ctx) => deleteOrphanedUploads(payload, ctx),
  },
  "uploads.orphans-dispatch": {
    scope: "system",
    payload: orphanSettings,
    attempts: 3,
    globalConcurrency: 1,
    run: (payload, ctx) => dispatchOrphanCleanup(payload, ctx),
  },
});

export const schedules = defineSchedules({
  "uploads.orphans-daily": {
    job: "uploads.orphans-dispatch",
    cron: "30 3 * * *",
    enabledByDefault: true,
    settings: orphanSettings,
    defaultSettings: {
      graceHours: 24,
      maxObjectsPerRun: 10000,
      maxOrganizationsPerRun: 20,
      purgeDeletedOrganizations: true,
    },
  },
});
