"use server";

import { auditActor, trackAudit } from "@/shared/lib/audit";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import {
  updateSettingsSchema,
  type SettingsValues,
} from "../../contracts/settings.schemas";
import { changedSettings, readSettings } from "../settings";

const updateSettings = defineCommand({
  key: "quotes.update-settings",
  module: "quotes",
  access: "module",
  permission: "quotes.manage",
  input: updateSettingsSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.settings-changed"],
  run: async (
    { version, ...values },
    context,
    emit,
  ): Promise<OperationResult<void>> => {
    const { organizationId } = context;
    const changed: (keyof SettingsValues)[] = [];
    const result = await prisma.$transaction(
      async (tx): Promise<OperationResult<void>> => {
        await lockForOrganization(tx, organizationId, "quotes.settings");
        const saved = await readSettings(tx, context);
        if (saved.version !== version) {
          return failure("core.record-changed");
        }
        changed.push(...changedSettings(saved, values));
        if (changed.length === 0) {
          return { success: true };
        }
        await (version === null
          ? tx.quoteSettings.create({ data: { ...values, organizationId } })
          : tx.quoteSettings.updateMany({
              where: { organizationId },
              data: values,
            }));
        await emit(
          "quotes.settings-changed",
          { changedFields: changed },
          { tx },
        );
        return { success: true };
      },
    );
    if (result.success && changed.length > 0) {
      await trackAudit({
        ...auditActor(context),
        action: "quotes.settings-changed",
        entityType: "quotes.settings",
        entityId: organizationId,
        newData: Object.fromEntries(
          changed.map((field) => [field, values[field]]),
        ),
      });
    }
    return result;
  },
});

export async function updateSettingsCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateSettings, input, confirmation);
}
