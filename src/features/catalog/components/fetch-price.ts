import { z } from "zod";
import type { FoundPrice } from "../contracts/price.types";

interface PriceQuestion {
  variantId: string;
  companyId: string | null;
  quantity: string;
  day: string;
  currency: string;
}

export type PriceResult =
  { success: true; price: FoundPrice } | { success: false; code: string };

const priceSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("priced"),
    unitPrice: z.string(),
    priceListId: z.string(),
    priceListName: z.string(),
  }),
  z.object({ status: z.literal("no-price") }),
  z.object({ status: z.literal("not-found") }),
]);

const refusalSchema = z.object({ error: z.string() });

export async function fetchPrice({
  companyId,
  ...question
}: PriceQuestion): Promise<PriceResult> {
  const query = new URLSearchParams({
    ...question,
    ...(companyId !== null && { companyId }),
  });
  const response = await fetch(`/api/catalog/price?${query}`, {
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  const body: unknown = await response.json();
  return response.ok
    ? { success: true, price: priceSchema.parse(body) }
    : { success: false, code: refusalSchema.parse(body).error };
}
