import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { previewTotalsSchema } from "../../contracts/quote.schemas";
import type { TotalsPreview } from "../../contracts/quote.types";
import { namedTotals } from "../named-rates";
import { priceItems } from "../price-items";
import { refusal } from "../quote-client";

export async function previewTotalsQuery(
  input: unknown,
): Promise<TotalsPreview> {
  const context = await requirePermission("quotes.view");
  const { data } = previewTotalsSchema.safeParse(input);
  if (data === undefined) {
    throw refusal("core.invalid-input");
  }
  const { currency } = data;
  const priced = await priceItems(prisma, context, {
    ...data,
    mayCompanyBeArchived: true,
  });
  const countable = priced.flatMap((item) =>
    item === null || item.unitPrice === null
      ? []
      : [{ ...item, unitPrice: item.unitPrice }],
  );
  const counted =
    countable.length === priced.length
      ? namedTotals(countable, currency)
      : null;
  return {
    items: priced.map(
      (item, index) =>
        item && {
          code: item.code,
          name: item.name,
          unitName: item.unitName,
          quantityDigits: item.quantityDigits,
          taxRateName: item.taxRateName,
          listPrice: item.listPrice,
          priceListName: item.priceListName,
          unitPrice: item.unitPrice,
          net: counted?.items[index] ?? null,
        },
    ),
    totals: counted && {
      net: counted.net,
      tax: counted.tax,
      gross: counted.gross,
      rates: counted.rates,
    },
  };
}
