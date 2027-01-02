import type { ItemBefore } from "../contracts/quote.types";

interface ComparedItem {
  variantId: string | null;
  name: string;
  unitPrice: string;
  taxRateName: string;
}

function changedFrom<Value>(before: Value, now: Value): Value | null {
  return before === now ? null : before;
}

function difference(
  versionNumber: number,
  before: ComparedItem,
  now: ComparedItem,
): ItemBefore | null {
  const changed = {
    name: changedFrom(before.name, now.name),
    unitPrice: changedFrom(before.unitPrice, now.unitPrice),
    taxRateName: changedFrom(before.taxRateName, now.taxRateName),
  };
  return Object.values(changed).every((value) => value === null)
    ? null
    : { versionNumber, ...changed };
}

// WHY: only products are compared. An item typed by hand has nothing that says it is the same.
export function itemsBefore(
  items: readonly ComparedItem[],
  earlier: { versionNumber: number; items: readonly ComparedItem[] } | null,
): (ItemBefore | null)[] {
  if (earlier === null) {
    return items.map(() => null);
  }
  const waiting = [...earlier.items];
  return items.map((item) => {
    const index = waiting.findIndex(
      ({ variantId }) => variantId !== null && variantId === item.variantId,
    );
    if (index === -1) {
      return null;
    }
    const [found] = waiting.splice(index, 1);
    return difference(earlier.versionNumber, found, item);
  });
}
