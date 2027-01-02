"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { taxRateArchive } from "../../archives";
import { lockDictionaries, refusal } from "../catalog-client";

const archiveTaxRate = defineCommand({
  key: "catalog.archive-tax-rate",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: archiveInputSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.dictionary-changed"],
  run: (input, context, emit) =>
    runArchive(taxRateArchive, context, input, async (tx, { recordId }) => {
      const { organizationId } = context;
      await lockDictionaries(tx, context);
      const products = await tx.product.count({
        where: { organizationId, taxRateId: recordId, archivedAt: null },
      });
      if (products > 0) {
        throw refusal("catalog.tax-rate-in-use");
      }
      await tx.catalogSettings.updateMany({
        where: { organizationId, defaultTaxRateId: recordId },
        data: { defaultTaxRateId: null },
      });
      await emit(
        "catalog.dictionary-changed",
        { kind: "tax-rate", change: "archived", id: recordId },
        { tx },
      );
    }),
});

export async function archiveTaxRateCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveTaxRate, input, confirmation);
}
