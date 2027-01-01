"use server";

import { can } from "@/shared/lib/auth/permissions";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { setCostsSchema } from "../../contracts/cost.schemas";
import { lockDictionaries } from "../catalog-client";
import { readProductCosts, saveCosts } from "../costs";
import { readSettings } from "../settings";

const setCosts = defineCommand({
  key: "catalog.set-costs",
  module: "catalog",
  access: "module",
  permission: "catalog.edit-prices",
  input: setCostsSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.costs-changed"],
  run: async (
    { version, ...values },
    context,
    emit,
  ): Promise<OperationResult<void>> => {
    if (!can(context, "catalog.view-costs")) {
      return failure("core.denied");
    }
    return prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      const { productId, minMarginPercent, variants } = values;
      await lockDictionaries(tx, context);
      const product = await tx.product.findFirst({
        where: { id: productId, organizationId, archivedAt: null },
        select: {
          variants: {
            where: { organizationId, archivedAt: null },
            select: { id: true },
          },
        },
      });
      if (product === null) {
        return failure("core.record-not-found");
      }
      const saved = await readProductCosts(tx, context, productId);
      if (saved.version !== version) {
        return failure("core.record-changed");
      }
      const ofProduct = new Set(product.variants.map(({ id }) => id));
      if (!variants.every(({ variantId }) => ofProduct.has(variantId))) {
        return failure("catalog.variant-not-found");
      }
      const isChanged =
        saved.minMarginPercent !== minMarginPercent ||
        variants.some(
          ({ variantId, cost }) =>
            (saved.costs.get(variantId) ?? null) !== cost,
        );
      if (!isChanged) {
        return { success: true };
      }
      if ((await readSettings(tx, context)).currency === null) {
        return failure("catalog.cost-currency-needed");
      }
      await saveCosts(tx, context, values);
      await emit("catalog.costs-changed", { productId }, { tx });
      return { success: true };
    });
  },
});

export async function setCostsCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(setCosts, input, confirmation);
}
