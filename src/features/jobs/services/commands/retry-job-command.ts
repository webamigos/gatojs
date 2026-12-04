"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { retryJobInputSchema } from "../../contracts/jobs-admin.schemas";
import { readJobsEnv } from "../../env";
import { retryFailedJob } from "../../runtime/admin-queue";
import { producerConnection } from "../../runtime/connection";
import { adminJobRegistry } from "../admin-registry";
import {
  auditJobAttempt,
  refusalResult,
  type JobRefusalCode,
} from "./job-attempt";

const retryJob = defineCommand({
  key: "jobs.retry",
  module: "jobs",
  access: "global-admin",
  input: retryJobInputSchema,
  failureMessage: "Could not retry the job",
  deniedMessage: "You do not have permission to retry jobs",
  run: async (
    input,
    context,
  ): Promise<OperationResult<{ job: string; jobId: string }>> => {
    const refuse = (code: JobRefusalCode) =>
      auditJobAttempt(context, {
        action: "job.retried",
        entityId: input.jobId,
        outcome: { outcome: "refused", code },
      }).then(() => refusalResult(code));

    if (adminJobRegistry().registry.job(input.job) === undefined) {
      return refuse("unknown-job");
    }
    const env = readJobsEnv();
    const result = await retryFailedJob(
      { connection: producerConnection(env), prefix: env.JOBS_PREFIX },
      input.job,
      input.jobId,
    );
    if (result.status === "refused") {
      return refuse(result.code);
    }
    await auditJobAttempt(context, {
      action: "job.retried",
      entityId: input.jobId,
      outcome: {
        outcome: "succeeded",
        job: input.job,
        jobId: input.jobId,
      },
    });
    return { success: true, data: { job: input.job, jobId: input.jobId } };
  },
});

export async function retryJobCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ job: string; jobId: string }>> {
  return runCommand(retryJob, input, confirmation);
}
