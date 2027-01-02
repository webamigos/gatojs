import type { Prisma } from "@/generated/prisma/client";
import type { PriceStep } from "../contracts/price.types";

export function priceStep({
  minQuantity,
  unitPrice,
}: {
  minQuantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
}): PriceStep {
  return { minQuantity: minQuantity.toFixed(), unitPrice: unitPrice.toFixed() };
}
