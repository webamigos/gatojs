import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { previewPriceSchema } from "../../contracts/price.schemas";
import type { FoundPrice } from "../../contracts/price.types";
import { refusal } from "../catalog-client";
import { priceFor } from "../price-for";

export async function previewPriceQuery(input: unknown): Promise<FoundPrice> {
  const context = await requirePermission("catalog.view");
  const { data } = previewPriceSchema.safeParse(input);
  if (data === undefined) {
    throw refusal("core.invalid-input");
  }
  const { variantId, quantity, ...request } = data;
  const [found] = await priceFor(prisma, context, {
    ...request,
    lines: [{ variantId, quantity }],
  });
  return found;
}
