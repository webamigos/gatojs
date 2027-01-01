"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteUnitSchema } from "../../contracts/dictionary.schemas";
import { lockDictionaries } from "../catalog-client";
import { isUnitUsed } from "../unit-usage";

const deleteUnit = defineCommand({
  key: "catalog.delete-unit",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: deleteUnitSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.dictionary-changed"],
  run: ({ id }, context, emit): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      await lockDictionaries(tx, context);
      if (await isUnitUsed(tx, context, id)) {
        return failure("catalog.unit-in-use");
      }
      const { count } = await tx.catalogUnit.deleteMany({
        where: { id, organizationId: context.organizationId },
      });
      if (count === 0) {
        return failure("catalog.unit-not-found");
      }
      await emit(
        "catalog.dictionary-changed",
        { kind: "unit", change: "deleted", id },
        { tx },
      );
      return { success: true };
    }),
});

export async function deleteUnitCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(deleteUnit, input, confirmation);
}
