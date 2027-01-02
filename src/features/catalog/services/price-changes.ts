import { compareDecimals } from "@/shared/lib/numbers";
import type { VariantSteps } from "../contracts/price.schemas";

export interface PriceItem {
  variantId: string;
  minQuantity: string;
  unitPrice: string;
}

export interface PriceChange {
  variantId: string;
  minQuantity: string;
  before: string | null;
  after: string | null;
}

function isSameStep(a: PriceItem, b: PriceItem): boolean {
  return (
    a.variantId === b.variantId &&
    compareDecimals(a.minQuantity, b.minQuantity) === 0
  );
}

export function itemsOf(variants: readonly VariantSteps[]): PriceItem[] {
  return variants.flatMap(({ variantId, steps }) =>
    steps.map((step) => ({ variantId, ...step })),
  );
}

export function hasRepeatedStep(items: readonly PriceItem[]): boolean {
  return items.some((item, index) =>
    items.slice(index + 1).some((other) => isSameStep(item, other)),
  );
}

export function priceChanges(
  saved: readonly PriceItem[],
  typed: readonly PriceItem[],
): PriceChange[] {
  const removed = saved
    .filter((item) => !typed.some((other) => isSameStep(item, other)))
    .map(({ unitPrice, ...step }) => ({
      ...step,
      before: unitPrice,
      after: null,
    }));
  const written = typed.flatMap(({ unitPrice, ...step }) => {
    const before =
      saved.find((item) => isSameStep(item, { ...step, unitPrice }))
        ?.unitPrice ?? null;
    return before !== null && compareDecimals(before, unitPrice) === 0
      ? []
      : [{ ...step, before, after: unitPrice }];
  });
  return [...removed, ...written];
}
