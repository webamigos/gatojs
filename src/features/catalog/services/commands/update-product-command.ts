"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateProductSchema } from "../../contracts/product.schemas";
import { lockDictionaries } from "../catalog-client";
import { changedProductFields, hasSameVariants } from "../product-changes";
import { requireTaxRate } from "../require-tax-rate";
import { requireUnit } from "../require-unit";
import { assertCodesDiffer, CODE_TAKEN, saveVariants } from "../save-variants";
import { refuseTaken } from "../unique-value";

const updateProduct = defineCommand({
  key: "catalog.update-product",
  module: "catalog",
  access: "module",
  permission: "catalog.edit",
  input: updateProductSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.product-updated"],
  run: (
    { id, version, ...values },
    context,
    emit,
  ): Promise<OperationResult<void>> => {
    const { variants, ...fields } = values;
    assertCodesDiffer(variants);
    return refuseTaken(CODE_TAKEN, () =>
      prisma.$transaction(async (tx) => {
        const { organizationId } = context;
        const active = { id, organizationId, archivedAt: null };
        const loaded = { ...active, ...unchangedSince(version) };
        const changedMeanwhile = () =>
          recordChangedOrNotFound(() => tx.product.count({ where: active }));

        await lockDictionaries(tx, context);
        const saved = await tx.product.findFirst({
          where: loaded,
          select: {
            name: true,
            description: true,
            unitId: true,
            taxRateId: true,
            variants: {
              where: { organizationId, archivedAt: null },
              orderBy: [{ position: "asc" }, { id: "asc" }],
              select: { id: true, code: true, name: true },
            },
          },
        });
        if (saved === null) {
          return changedMeanwhile();
        }
        if (!hasSameVariants(saved.variants, variants)) {
          return failure("core.record-changed");
        }
        const changedFields = changedProductFields(saved, values);
        if (changedFields.length === 0) {
          return { success: true };
        }
        if (changedFields.includes("unitId")) {
          await requireUnit(tx, context, fields.unitId);
        }
        if (changedFields.includes("taxRateId")) {
          await requireTaxRate(tx, context, fields.taxRateId);
        }
        const { count } = await tx.product.updateMany({
          where: loaded,
          data: fields,
        });
        if (count === 0) {
          return changedMeanwhile();
        }
        await saveVariants(tx, context, {
          productId: id,
          saved: saved.variants,
          variants,
        });
        await emit(
          "catalog.product-updated",
          { productId: id, changedFields },
          { tx },
        );
        return { success: true };
      }),
    );
  },
});

export async function updateProductCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateProduct, input, confirmation);
}
