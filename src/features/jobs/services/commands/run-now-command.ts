"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { runCommand } from "@/shared/lib/commands/run-command";
import { enqueueJob } from "@/shared/lib/jobs/enqueue-job";
import { jobOrigin, systemOrigin } from "@/shared/lib/jobs/origin";
import type { OperationResult } from "@/shared/types/common";
import { runNowInputSchema } from "../../contracts/jobs-admin.schemas";
import { adminJobRegistry } from "../admin-registry";
import {
  auditJobAttempt,
  refusalResult,
  type JobRefusalCode,
} from "./job-attempt";

const ORGANIZATION_TIMEZONE = "organization";

const runNow = defineCommand({
  key: "jobs.run-now",
  module: "jobs",
  access: "global-admin",
  input: runNowInputSchema,
  failureCode: "jobs.run-now-failed",
  deniedCode: "jobs.run-now-denied",
  run: async (
    input,
    context,
  ): Promise<OperationResult<{ job: string; outboxId: string }>> => {
    const refuse = (code: JobRefusalCode) =>
      auditJobAttempt(context, {
        action: "job.triggered",
        entityId: input.scheduleId,
        outcome: { outcome: "refused", code },
      }).then(() => refusalResult(code));

    const { registry, enabledModules } = adminJobRegistry();
    const registered = registry
      .schedules()
      .find(({ id }) => id === input.scheduleId);
    if (registered === undefined) {
      return refuse("unknown-job");
    }
    const runsForOrganization =
      registered.definition.timezone === ORGANIZATION_TIMEZONE;
    if (runsForOrganization && input.shownOrganizationId === undefined) {
      return failure("jobs.run-now-failed");
    }
    if (
      runsForOrganization &&
      input.shownOrganizationId !== context.organizationId
    ) {
      return refuse("organization-switched");
    }
    const schedule = registry
      .effectiveSchedules(enabledModules)
      .find(({ id }) => id === input.scheduleId);
    if (schedule === undefined) {
      return refuse("schedule-disabled");
    }
    const { outboxId } = await enqueueJob(
      runsForOrganization
        ? jobOrigin(context)
        : systemOrigin("jobs.run-now", context.userId),
      schedule.job,
      schedule.settings,
    );
    await auditJobAttempt(context, {
      action: "job.triggered",
      entityId: input.scheduleId,
      outcome: {
        outcome: "succeeded",
        job: schedule.job,
        jobId: outboxId,
        scheduleId: input.scheduleId,
      },
    });
    return { success: true, data: { job: schedule.job, outboxId } };
  },
});

export async function runNowCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ job: string; outboxId: string }>> {
  return runCommand(runNow, input, confirmation);
}
