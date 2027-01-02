import type { ItemBefore } from "../contracts/quote.types";

interface ComparedItem {
  variantId: string | null;
  name: string;
  unitPrice: string;
  taxRateName: string;
}





// WHY: only products are compared. An item typed by hand has nothing that says it is the same.
export function itemsBefore(
  items: readonly ComparedItem[],
  earlier: { versionNumber: number; items: readonly ComparedItem[] } | null,
): (ItemBefore | null)[] {
  throw new Error("not implemented");
}
