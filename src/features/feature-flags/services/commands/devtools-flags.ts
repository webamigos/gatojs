"use server";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { assertServiceModeConfirmed } from "@/shared/lib/auth/service-mode";
import { resolveCommandResult } from "@/shared/lib/commands/command-errors";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";
import type { DevtoolsFlag } from "../../contracts/flag-pages.types";
import { flagsOfOrganization } from "../flags-of-organization";

export async function devtoolsFlags(
  confirmation?: unknown,
): Promise<OperationResult<DevtoolsFlag[]>> {
  const context = await requireModuleAccess("feature-flags");
  try {
    assertServiceModeConfirmed(context, confirmation);
    const data = await runInRequestOrganization(context, () =>
      flagsOfOrganization(context),
    );
    return { success: true, data };
  } catch (error) {
    return resolveCommandResult(
      handleCommandError(error, { code: "feature-flags.devtools-failed" }),
    );
  }
}
