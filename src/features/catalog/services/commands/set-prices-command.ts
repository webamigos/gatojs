"use server";

import { auditActor, trackAudit } from "@/shared/lib/audit";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import {
  setPricesSchema,
  type VariantSteps,
} from "../../contracts/price.schemas";
import {
  refusal,
  type CatalogClient,
  type CatalogContext,
} from "../catalog-client";
import {
  hasRepeatedStep,
  itemsOf,
  priceChanges,
  type PriceChange,
} from "../price-changes";
import { assertQuantity } from "../quantity";

interface PricesToSave {
  priceListId: string;
  variants: readonly VariantSteps[];
}

async function assertVariants(
  tx: CatalogClient,
  { organizationId }: CatalogContext,
  variants: readonly VariantSteps[],
): Promise<void> {
  const found = await tx.productVariant.findMany({
    where: {
      organizationId,
      id: { in: variants.map(({ variantId }) => variantId) },
      archivedAt: null,
      product: { archivedAt: null },
    },
    select: {
      id: true,
      product: { select: { unit: { select: { quantityDigits: true } } } },
    },
  });
  const digits = new Map(
    found.map(({ id, product }) => [id, product.unit.quantityDigits]),
  );
  for (const { variantId, steps } of variants) {
    const quantityDigits = digits.get(variantId);
    if (quantityDigits === undefined) {
      throw refusal("catalog.variant-not-found");
    }
    steps.forEach(({ minQuantity }) =>
      assertQuantity(minQuantity, quantityDigits),
    );
  }
}

async function savePrices(
  tx: CatalogClient,
  { organizationId }: CatalogContext,
  { priceListId, variants }: PricesToSave,
): Promise<PriceChange[]> {
  const where = {
    organizationId,
    priceListId,
    variantId: { in: variants.map(({ variantId }) => variantId) },
  };
  const saved = await tx.priceListItem.findMany({
    where,
    select: { variantId: true, minQuantity: true, unitPrice: true },
  });
  const items = itemsOf(variants);
  const changes = priceChanges(
    saved.map(({ variantId, minQuantity, unitPrice }) => ({
      variantId,
      minQuantity: minQuantity.toFixed(),
      unitPrice: unitPrice.toFixed(),
    })),
    items,
  );
  if (changes.length > 0) {
    await tx.priceListItem.deleteMany({ where });
    await tx.priceListItem.createMany({
      data: items.map((item) => ({ ...item, organizationId, priceListId })),
    });
  }
  return changes;
}

const setPrices = defineCommand({
  key: "catalog.set-prices",
  module: "catalog",
  access: "module",
  permission: "catalog.edit-prices",
  input: setPricesSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.prices-changed"],
  run: async (
    { priceListId, version, variants },
    context,
    emit,
  ): Promise<OperationResult<void>> => {
    if (hasRepeatedStep(itemsOf(variants))) {
      return failure("catalog.duplicate-step");
    }
    const { organizationId } = context;
    const changes: PriceChange[] = [];
    const result = await prisma.$transaction(
      async (tx): Promise<OperationResult<void>> => {
        const active = { id: priceListId, organizationId, archivedAt: null };
        const { count } = await tx.priceList.updateMany({
          where: { ...active, ...unchangedSince(version) },
          data: { updatedAt: new Date() },
        });
        if (count === 0) {
          return recordChangedOrNotFound(() =>
            tx.priceList.count({ where: active }),
          );
        }
        await assertVariants(tx, context, variants);
        changes.push(
          ...(await savePrices(tx, context, { priceListId, variants })),
        );
        if (changes.length > 0) {
          await emit(
            "catalog.prices-changed",
            { priceListId, changedPrices: changes.length },
            { tx },
          );
        }
        return { success: true };
      },
    );
    if (result.success && changes.length > 0) {
      await trackAudit({
        ...auditActor(context),
        action: "catalog.prices-changed",
        entityType: "catalog.price-list",
        entityId: priceListId,
        newData: { prices: changes },
      });
    }
    return result;
  },
});

export async function setPricesCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(setPrices, input, confirmation);
}
