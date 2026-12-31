"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { removeFlagValuesSchema } from "../../contracts/flag-change.schemas";
import { isFlagInCode } from "../../registry";
import { readAppValue } from "../app-value";
import { saveFlagChange } from "../save-flag-change";

const removeFlagValues = defineCommand({
  key: "feature-flags.remove-flag-values",
  module: "feature-flags",
  access: "global-admin",
  blockedWhenImpersonating: true,
  input: removeFlagValuesSchema,
  failureCode: "feature-flags.change-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["feature-flags.changed"],
  run: async (
    { key },
    context,
    emit,
  ): Promise<OperationResult<{ key: string }>> => {
    if (isFlagInCode(key)) {
      return failure("feature-flags.still-in-code");
    }
    return saveFlagChange({
      key,
      context,
      auditedOrganizationId: context.organizationId,
      change: async (tx) => {
        const previous = await readAppValue(tx, key);
        const app = await tx.featureFlagValue.deleteMany({ where: { key } });
        const organizations = await withoutTenantScope(
          "feature-flags: the values of a flag that left the code go away everywhere",
          () => tx.featureFlagOrganizationValue.deleteMany({ where: { key } }),
        );
        if (app.count + organizations.count === 0) {
          return null;
        }
        await emit(
          "feature-flags.changed",
          {
            key,
            targetOrganizationId: null,
            previous: previous.state,
            next: "removed",
          },
          { tx },
        );
        return {
          oldData: { ...previous, organizations: organizations.count },
          newData: null,
        };
      },
    });
  },
});

export async function removeFlagValuesCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ key: string }>> {
  return runCommand(removeFlagValues, input, confirmation);
}
