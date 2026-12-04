import { trackAudit } from "@/shared/lib/audit";
import type { CommandContext } from "@/shared/lib/commands/define-command";

export type JobRefusalCode =
  "unknown-job" | "not-found" | "not-failed" | "schedule-disabled";

export type JobAttemptOutcome =
  | { outcome: "succeeded"; job: string; jobId: string; scheduleId?: string }
  | { outcome: "refused"; code: JobRefusalCode };

const REFUSAL_MESSAGES: Record<JobRefusalCode, string> = {
  "unknown-job": "Unknown job",
  "not-found": "The job no longer exists",
  "not-failed": "The job is no longer failed",
  "schedule-disabled": "The schedule is disabled",
};

export function refusalResult(code: JobRefusalCode): {
  success: false;
  error: string;
} {
  return { success: false, error: REFUSAL_MESSAGES[code] };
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
    organizationId: context.organizationId,
    actorUserId: context.userId,
    channel: "WEB",
    serviceMode: context.serviceMode,
    newData: attempt.outcome,
  });
}
