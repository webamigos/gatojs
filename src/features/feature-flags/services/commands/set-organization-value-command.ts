"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { runForOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { setOrganizationValueSchema } from "../../contracts/flag-change.schemas";
import { isFlagInCode } from "../../registry";
import {
  NO_ORGANIZATION_VALUE,
  readOrganizationValue,
  writeOrganizationValue,
  type OrganizationValue,
} from "../organization-value";
import { saveFlagChange } from "../save-flag-change";

const REASON = "feature-flags: an admin sets the value of any organization";

const setOrganizationValue = defineCommand({
  key: "feature-flags.set-organization-value",
  module: "feature-flags",
  access: "global-admin",
  blockedWhenImpersonating: true,
  input: setOrganizationValueSchema,
  failureCode: "feature-flags.change-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["feature-flags.changed"],
  run: async (
    { key, targetOrganizationId, value, note },
    context,
    emit,
  ): Promise<OperationResult<{ key: string }>> => {
    if (!isFlagInCode(key)) {
      return failure("feature-flags.unknown-flag");
    }
    const inTarget = <T>(work: () => Promise<T>) =>
      runForOrganization(targetOrganizationId, REASON, work);
    const organization = await inTarget(async () =>
      prisma.organization.findUnique({
        where: { id: targetOrganizationId },
        select: { id: true },
      }),
    );
    if (organization === null) {
      return failure("feature-flags.organization-missing");
    }
    const next: OrganizationValue =
      value === "default"
        ? NO_ORGANIZATION_VALUE
        : { value, note: note || null };
    return saveFlagChange({
      key,
      context,
      auditedOrganizationId: targetOrganizationId,
      change: async (tx) => {
        const previous = await inTarget(() =>
          readOrganizationValue(tx, targetOrganizationId, key),
        );
        if (previous.value === value && previous.note === next.note) {
          return null;
        }
        await inTarget(() =>
          writeOrganizationValue(tx, {
            organizationId: targetOrganizationId,
            key,
            updatedById: context.userId,
            next,
          }),
        );
        await emit(
          "feature-flags.changed",
          { key, targetOrganizationId, previous: previous.value, next: value },
          { tx },
        );
        return { oldData: { ...previous }, newData: { ...next } };
      },
    });
  },
});

export async function setOrganizationValueCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ key: string }>> {
  return runCommand(setOrganizationValue, input, confirmation);
}
