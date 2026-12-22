import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";
import { dispatchAuditLogPruning } from "./services/jobs/dispatch-audit-log-pruning";
import { pruneAccountAuditLogs } from "./services/jobs/prune-account-audit-logs";
import { pruneAuditLogs } from "./services/jobs/prune-audit-logs";

const retentionSettings = z.object({
  olderThanDays: z.number().int().min(1).max(3650),
});

export const jobs = defineJobs({
  "audit-logs.prune": {
    scope: "organization",
    payload: retentionSettings,
    attempts: 3,
    globalConcurrency: 1,
    run: (payload, ctx) => pruneAuditLogs(payload.olderThanDays, ctx),
  },
  "audit-logs.prune-accounts": {
    scope: "system",
    payload: retentionSettings,
    attempts: 3,
    globalConcurrency: 1,
    run: (payload, ctx) => pruneAccountAuditLogs(payload.olderThanDays, ctx),
  },
  "audit-logs.prune-dispatch": {
    scope: "system",
    payload: retentionSettings,
    attempts: 3,
    globalConcurrency: 1,
    run: (payload, ctx) => dispatchAuditLogPruning(payload, ctx),
  },
});

export const schedules = defineSchedules({
  "audit-logs.prune-daily": {
    job: "audit-logs.prune-dispatch",
    cron: "0 3 * * *",
    enabledByDefault: false,
    settings: retentionSettings,
    defaultSettings: { olderThanDays: 365 },
  },
});
