"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { productArchive } from "../../archives";

const archiveProduct = defineCommand({
  key: "catalog.archive-product",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: archiveInputSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.product-archived"],
  run: (input, context, emit) =>
    runArchive(productArchive, context, input, (tx, { recordId }) =>
      emit("catalog.product-archived", { recordId }, { tx }),
    ),
});

export async function archiveProductCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveProduct, input, confirmation);
}
