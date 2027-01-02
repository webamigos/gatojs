"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createProductSchema } from "../../contracts/product.schemas";
import { lockDictionaries } from "../catalog-client";
import { requireTaxRate } from "../require-tax-rate";
import { requireUnit } from "../require-unit";
import { assertCodesDiffer, CODE_TAKEN, saveVariants } from "../save-variants";
import { refuseTaken } from "../unique-value";

const createProduct = defineCommand({
  key: "catalog.create-product",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: createProductSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.product-created"],
  run: (
    { variants, ...fields },
    context,
    emit,
  ): Promise<OperationResult<{ id: string }>> => {
    assertCodesDiffer(variants);
    return refuseTaken(CODE_TAKEN, () =>
      prisma.$transaction(async (tx) => {
        await lockDictionaries(tx, context);
        await requireUnit(tx, context, fields.unitId);
        await requireTaxRate(tx, context, fields.taxRateId);
        const product = await tx.product.create({
          data: { ...fields, organizationId: context.organizationId },
          select: { id: true },
        });
        await saveVariants(tx, context, {
          productId: product.id,
          saved: [],
          variants,
        });
        await emit(
          "catalog.product-created",
          { productId: product.id },
          { tx },
        );
        return { success: true, data: product };
      }),
    );
  },
});

export async function createProductCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createProduct, input, confirmation);
}
