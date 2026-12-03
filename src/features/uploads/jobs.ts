import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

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

// WHY: handlers load lazily; a static import makes the registry import storage,
// which imports @/env, which re-exports the registry (cycle), and pulls in the S3 SDK.
export const jobs = defineJobs({
  "uploads.orphans": {
    scope: "organization",
    payload: orphanPayload,
    attempts: 3,
    globalConcurrency: 1,
    run: async (payload, ctx) => {
      const { deleteOrphanedUploads } =
        await import("./services/jobs/delete-orphaned-uploads");
      return deleteOrphanedUploads(payload, ctx);
    },
  },
  "uploads.orphans-dispatch": {
    scope: "system",
    payload: orphanSettings,
    attempts: 3,
    globalConcurrency: 1,
    run: async (payload, ctx) => {
      const { dispatchOrphanCleanup } =
        await import("./services/jobs/dispatch-orphan-cleanup");
      return dispatchOrphanCleanup(payload, ctx);
    },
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
