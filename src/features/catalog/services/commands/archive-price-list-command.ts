"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { priceListArchive } from "../../archives";

const archivePriceList = defineCommand({
  key: "catalog.archive-price-list",
  module: "catalog",
  access: "module",
  permission: "catalog.edit-prices",
  input: archiveInputSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.price-list-archived"],
  run: (input, context, emit) =>
    runArchive(priceListArchive, context, input, (tx, { recordId }) =>
      emit("catalog.price-list-archived", { recordId }, { tx }),
    ),
});

export async function archivePriceListCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archivePriceList, input, confirmation);
}
