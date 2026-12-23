"use server";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { assertServiceModeConfirmed } from "@/shared/lib/auth/service-mode";
import { resolveCommandResult } from "@/shared/lib/commands/command-errors";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";
import type { JobsOverview } from "../../contracts/jobs-admin.types";
import { getJobsOverviewQuery } from "../queries/jobs-overview-query";

type DevtoolsJobsOverview = Pick<JobsOverview, "counts" | "workers">;

export async function devtoolsJobsOverview(
  confirmation?: unknown,
): Promise<OperationResult<DevtoolsJobsOverview>> {
  const context = await requireModuleAccess("jobs");
  try {
    assertServiceModeConfirmed(context, confirmation);
    const { counts, workers } = await runInRequestOrganization(
      context,
      getJobsOverviewQuery,
    );
    return { success: true, data: { counts, workers } };
  } catch (error) {
    return resolveCommandResult(
      handleCommandError(error, { code: "jobs.devtools-overview-failed" }),
    );
  }
}
