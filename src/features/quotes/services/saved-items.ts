import type { QuoteItemInput } from "../contracts/quote.schemas";
import type { QuoteClient, QuoteContext } from "./quote-client";

const ITEM = {
  id: true,
  variantId: true,
  code: true,
  name: true,
  description: true,
  unitName: true,
  quantityDigits: true,
  quantity: true,
  listPrice: true,
  priceListName: true,
  unitPrice: true,
  discountPercent: true,
  net: true,
  taxRateId: true,
  taxRateName: true,
  taxPercent: true,
} as const;

export async function readItems(
  tx: QuoteClient,
  { organizationId }: QuoteContext,
  versionId: string,
) {
  const rows = await tx.quoteItem.findMany({
    where: { organizationId, versionId },
    orderBy: { position: "asc" },
    select: ITEM,
  });
  return rows.map((row) => ({
    ...row,
    quantity: row.quantity.toFixed(),
    listPrice: row.listPrice?.toFixed() ?? null,
    unitPrice: row.unitPrice.toFixed(),
    discountPercent: row.discountPercent.toFixed(),
    net: row.net.toFixed(),
    taxPercent: row.taxPercent.toFixed(),
  }));
}

export type SavedItem = Awaited<ReturnType<typeof readItems>>[number];

export function asTyped(item: SavedItem): QuoteItemInput {
  const { variantId, quantity, discountPercent, listPrice, unitPrice } = item;
  if (variantId !== null) {
    return {
      variantId,
      quantity,
      discountPercent,
      ...(listPrice === null && { unitPrice }),
    };
  }
  const { code, name, description, unitName, taxRateId } = item;
  return {
    variantId,
    code,
    name,
    description,
    unitName,
    quantity,
    unitPrice,
    discountPercent,
    taxRateId,
  };
}
