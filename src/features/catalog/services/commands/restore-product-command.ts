"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { productArchive } from "../../archives";

const restoreProduct = defineCommand({
  key: "catalog.restore-product",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: archiveInputSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.product-restored"],
  run: (input, context, emit) =>
    runRestore(productArchive, context, input, (tx, { recordId }) =>
      emit("catalog.product-restored", { recordId }, { tx }),
    ),
});

export async function restoreProductCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restoreProduct, input, confirmation);
}
