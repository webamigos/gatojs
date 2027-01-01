"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { saveTaxRateSchema } from "../../contracts/dictionary.schemas";

const saveTaxRate = defineCommand({
  key: "catalog.save-tax-rate",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: saveTaxRateSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.dictionary-changed"],
  run: (
    { id, name, percent },
    { organizationId },
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => {
      if (percent !== undefined) {
        const added = await tx.taxRate.create({
          data: { organizationId, name, percent },
          select: { id: true },
        });
        await emit(
          "catalog.dictionary-changed",
          { kind: "tax-rate", change: "added", id: added.id },
          { tx },
        );
        return { success: true, data: added };
      }
      if (id === undefined) {
        return failure("core.invalid-input");
      }
      const { count } = await tx.taxRate.updateMany({
        where: { id, organizationId, archivedAt: null },
        data: { name },
      });
      if (count === 0) {
        return failure("catalog.tax-rate-not-found");
      }
      await emit(
        "catalog.dictionary-changed",
        { kind: "tax-rate", change: "changed", id },
        { tx },
      );
      return { success: true, data: { id } };
    }),
});

export async function saveTaxRateCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(saveTaxRate, input, confirmation);
}
