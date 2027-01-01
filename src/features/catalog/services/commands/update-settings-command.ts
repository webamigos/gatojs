"use server";

import { can } from "@/shared/lib/auth/permissions";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateSettingsSchema } from "../../contracts/settings.schemas";
import { lockDictionaries } from "../catalog-client";
import { hasCosts } from "../costs";
import { requireTaxRate } from "../require-tax-rate";
import { requireUnit } from "../require-unit";
import {
  changedSettings,
  readSettings,
  type SettingsValues,
} from "../settings";

const updateSettings = defineCommand({
  key: "catalog.update-settings",
  module: "catalog",
  access: "module",
  permission: "catalog.edit-prices",
  input: updateSettingsSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.settings-changed"],
  run: async (
    { version, ...typed },
    context,
    emit,
  ): Promise<OperationResult<void>> => {
    if (
      typed.defaultMinMarginPercent !== undefined &&
      !can(context, "catalog.view-costs")
    ) {
      return failure("core.denied");
    }
    return prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      await lockDictionaries(tx, context);
      const saved = await readSettings(tx, context);
      if (saved.version !== version) {
        return failure("core.record-changed");
      }
      const values: SettingsValues = {
        ...typed,
        defaultMinMarginPercent:
          typed.defaultMinMarginPercent === undefined
            ? saved.defaultMinMarginPercent
            : typed.defaultMinMarginPercent,
      };
      const changedFields = changedSettings(saved, values);
      if (changedFields.length === 0) {
        return { success: true };
      }
      if (changedFields.includes("currency") && (await hasCosts(tx, context))) {
        return failure("catalog.cost-currency-locked");
      }
      if (values.defaultUnitId !== null) {
        await requireUnit(tx, context, values.defaultUnitId);
      }
      if (values.defaultTaxRateId !== null) {
        await requireTaxRate(tx, context, values.defaultTaxRateId);
      }
      await (version === null
        ? tx.catalogSettings.create({ data: { ...values, organizationId } })
        : tx.catalogSettings.updateMany({
            where: { organizationId },
            data: values,
          }));
      await emit("catalog.settings-changed", { changedFields }, { tx });
      return { success: true };
    });
  },
});

export async function updateSettingsCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateSettings, input, confirmation);
}
