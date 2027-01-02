"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { nameKey } from "../../contracts/catalog-text";
import { saveUnitSchema } from "../../contracts/dictionary.schemas";
import { lockDictionaries } from "../catalog-client";
import { isUnitUsed } from "../unit-usage";
import { refuseTaken } from "../unique-value";

const saveUnit = defineCommand({
  key: "catalog.save-unit",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: saveUnitSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.dictionary-changed"],
  run: (
    { id, name, quantityDigits },
    context,
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    refuseTaken("catalog.unit-name-taken", () =>
      prisma.$transaction(async (tx) => {
        const { organizationId } = context;
        const values = { name, nameKey: nameKey(name), quantityDigits };
        if (id === undefined) {
          const added = await tx.catalogUnit.create({
            data: { ...values, organizationId },
            select: { id: true },
          });
          await emit(
            "catalog.dictionary-changed",
            { kind: "unit", change: "added", id: added.id },
            { tx },
          );
          return { success: true, data: added };
        }
        await lockDictionaries(tx, context);
        const saved = await tx.catalogUnit.findFirst({
          where: { id, organizationId },
          select: { quantityDigits: true },
        });
        if (saved === null) {
          return failure("catalog.unit-not-found");
        }
        const isLowered = quantityDigits < saved.quantityDigits;
        if (isLowered && (await isUnitUsed(tx, context, id))) {
          return failure("catalog.unit-in-use");
        }
        await tx.catalogUnit.updateMany({
          where: { id, organizationId },
          data: values,
        });
        await emit(
          "catalog.dictionary-changed",
          { kind: "unit", change: "changed", id },
          { tx },
        );
        return { success: true, data: { id } };
      }),
    ),
});

export async function saveUnitCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(saveUnit, input, confirmation);
}
