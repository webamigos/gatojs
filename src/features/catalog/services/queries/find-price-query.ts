import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import { DomainError } from "@/shared/utils/error-handling";
import type {
  FindPriceInput,
  ReadPrice,
} from "../../contracts/catalog-for-ai.schemas";
import type { FoundPrice } from "../../contracts/price.types";
import { catalogDefaults } from "../catalog-defaults";
import { previewPriceQuery } from "./preview-price-query";

const NO_PRICE: ReadPrice = { price: null };
const NOT_FOUND: FoundPrice = { status: "not-found" };

async function priceOf(question: unknown): Promise<FoundPrice> {
  try {
    return await previewPriceQuery(question);
  } catch (error) {
    if (
      error instanceof DomainError &&
      error.code === "contacts.company-not-found"
    ) {
      return NOT_FOUND;
    }
    throw error;
  }
}

export async function findPriceQuery({
  variantId,
  companyId = null,
  quantity,
  day,
  ...asked
}: FindPriceInput & { companyId?: string | null }): Promise<ReadPrice> {
  const context = await requirePermission("catalog.view");
  const currency =
    asked.currency ?? (await catalogDefaults(prisma, context)).currency;
  const areIds = isId(variantId) && (companyId === null || isId(companyId));
  if (!areIds || currency === null) {
    return NO_PRICE;
  }
  const found = await priceOf({
    variantId,
    companyId,
    quantity,
    currency,
    day: day ?? calendarDayInTimeZone(new Date(), context.timezone),
  });
  return found.status === "priced"
    ? {
        price: {
          unitPrice: found.unitPrice,
          currency,
          priceListName: found.priceListName,
        },
      }
    : NO_PRICE;
}
