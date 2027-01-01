"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { variantArchive } from "../../archives";
import { assertVariantLeft } from "../variant-set";

const archiveVariant = defineCommand({
  key: "catalog.archive-variant",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: archiveInputSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.variant-archived"],
  run: (input, context, emit) =>
    runArchive(variantArchive, context, input, async (tx, { recordId }) => {
      await assertVariantLeft(tx, context, recordId);
      await emit("catalog.variant-archived", { recordId }, { tx });
    }),
});

export async function archiveVariantCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveVariant, input, confirmation);
}
