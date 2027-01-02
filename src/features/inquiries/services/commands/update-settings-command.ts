"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { updateSettingsSchema } from "../../contracts/settings.schemas";
import { readSettings } from "../settings";

const updateSettings = defineCommand({
  key: "inquiries.update-settings",
  module: "inquiries",
  access: "module",
  permission: "inquiries.manage",
  input: updateSettingsSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.settings-changed"],
  run: (
    { version, keepMonths },
    { organizationId },
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      await lockForOrganization(tx, organizationId, "inquiries.settings");
      const saved = await readSettings(tx, { organizationId });
      if (saved.version !== version) {
        return failure("core.record-changed");
      }
      if (saved.keepMonths === keepMonths) {
        return { success: true };
      }
      await (version === null
        ? tx.inquirySettings.create({ data: { organizationId, keepMonths } })
        : tx.inquirySettings.updateMany({
            where: { organizationId },
            data: { keepMonths },
          }));
      await emit("inquiries.settings-changed", { keepMonths }, { tx });
      return { success: true };
    }),
});

export async function updateSettingsCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateSettings, input, confirmation);
}
