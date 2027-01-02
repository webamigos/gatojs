import type { PriceListValues } from "../contracts/price.schemas";
import { periodOf } from "./price-list-period";

export interface SavedPriceList {
  name: string;
  currency: string;
  forEveryone: boolean;
  validFrom: Date | null;
  validTo: Date | null;
  groups: { groupId: string }[];
}

function hasSameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

export function changedPriceListFields(
  saved: SavedPriceList,
  typed: PriceListValues,
): (keyof PriceListValues)[] {
  const { validFrom, validTo } = periodOf(saved);
  const changes: Record<keyof PriceListValues, boolean> = {
    name: saved.name !== typed.name,
    currency: saved.currency !== typed.currency,
    forEveryone: saved.forEveryone !== typed.forEveryone,
    groupIds: !hasSameIds(
      saved.groups.map(({ groupId }) => groupId),
      typed.groupIds,
    ),
    validFrom: validFrom !== typed.validFrom,
    validTo: validTo !== typed.validTo,
  };
  return (Object.keys(changes) as (keyof PriceListValues)[]).filter(
    (field) => changes[field],
  );
}
