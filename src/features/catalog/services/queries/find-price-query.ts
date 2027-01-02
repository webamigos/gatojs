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

export async function findPriceQuery({
  variantId,
  companyId,
  quantity,
  day,
  ...asked
}: FindPriceInput): Promise<ReadPrice> {
  throw new Error("not implemented");
}
