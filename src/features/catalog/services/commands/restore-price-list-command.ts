"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { priceListArchive } from "../../archives";

const restorePriceList = defineCommand({
  key: "catalog.restore-price-list",
  module: "catalog",
  access: "module",
  permission: "catalog.edit-prices",
  input: archiveInputSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.price-list-restored"],
  run: (input, context, emit) =>
    runRestore(priceListArchive, context, input, (tx, { recordId }) =>
      emit("catalog.price-list-restored", { recordId }, { tx }),
    ),
});

export async function restorePriceListCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restorePriceList, input, confirmation);
}
