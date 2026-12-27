import { auditActor, trackAudit } from "@/shared/lib/audit";
import { failure } from "@/shared/lib/commands/command-errors";
import type { OperationResult } from "@/shared/types/common";
import type { CommandContext } from "@/shared/lib/commands/define-command";

export type JobRefusalCode =
  | "unknown-job"
  | "not-found"
  | "not-failed"
  | "schedule-disabled"
  | "organization-switched";

export type JobAttemptOutcome =
  | { outcome: "succeeded"; job: string; jobId: string; scheduleId?: string }
  | { outcome: "refused"; code: JobRefusalCode };

const REFUSAL_ERROR_CODES: Record<JobRefusalCode, string> = {
  "unknown-job": "jobs.unknown-job",
  "not-found": "jobs.job-not-found",
  "not-failed": "jobs.job-not-failed",
  "schedule-disabled": "jobs.schedule-disabled",
  "organization-switched": "jobs.organization-switched",
};

export function refusalResult(code: JobRefusalCode): OperationResult<never> {
  return failure(REFUSAL_ERROR_CODES[code]);
}

export function auditJobAttempt(
  context: CommandContext,
  attempt: {
    action: "job.retried" | "job.triggered";
    entityId: string;
    outcome: JobAttemptOutcome;
  },
): Promise<void> {
  return trackAudit({
    action: attempt.action,
    entityType: "job",
    entityId: attempt.entityId,
    ...auditActor(context),
    channel: "WEB",
    newData: attempt.outcome,
  });
}
