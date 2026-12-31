"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { setAppValueSchema } from "../../contracts/flag-change.schemas";
import { isFlagInCode } from "../../registry";
import { NO_APP_VALUE, readAppValue, type AppValue } from "../app-value";
import { saveFlagChange } from "../save-flag-change";

const setAppValue = defineCommand({
  key: "feature-flags.set-app-value",
  module: "feature-flags",
  access: "global-admin",
  blockedWhenImpersonating: true,
  input: setAppValueSchema,
  failureCode: "feature-flags.change-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["feature-flags.changed"],
  run: async (
    { key, state, note },
    context,
    emit,
  ): Promise<OperationResult<{ key: string }>> => {
    if (!isFlagInCode(key)) {
      return failure("feature-flags.unknown-flag");
    }
    if (state === "off-for-everybody" && !note) {
      return failure("feature-flags.note-required");
    }
    const next: AppValue =
      state === "default" ? NO_APP_VALUE : { state, note: note || null };
    return saveFlagChange({
      key,
      context,
      auditedOrganizationId: context.organizationId,
      change: async (tx) => {
        const previous = await readAppValue(tx, key);
        if (previous.state === state && previous.note === next.note) {
          return null;
        }
        if (state === "default") {
          await tx.featureFlagValue.delete({ where: { key } });
        } else {
          const value = { ...next, updatedById: context.userId };
          await tx.featureFlagValue.upsert({
            where: { key },
            create: { key, ...value },
            update: value,
          });
        }
        await emit(
          "feature-flags.changed",
          {
            key,
            targetOrganizationId: null,
            previous: previous.state,
            next: state,
          },
          { tx },
        );
        return { oldData: { ...previous }, newData: { ...next } };
      },
    });
  },
});

export async function setAppValueCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ key: string }>> {
  return runCommand(setAppValue, input, confirmation);
}
