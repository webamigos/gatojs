"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { variantArchive } from "../../archives";
import { assertVariantsNamed } from "../variant-set";

const restoreVariant = defineCommand({
  key: "catalog.restore-variant",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: archiveInputSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.variant-restored"],
  run: (input, context, emit) =>
    runRestore(variantArchive, context, input, async (tx, { recordId }) => {
      await assertVariantsNamed(tx, context, recordId);
      await emit("catalog.variant-restored", { recordId }, { tx });
    }),
});

export async function restoreVariantCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restoreVariant, input, confirmation);
}
