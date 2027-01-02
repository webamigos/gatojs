import { z } from "zod";
import type { PreviewTotalsInput } from "../contracts/quote.schemas";
import type { TotalsPreview } from "../contracts/quote.types";

export type PreviewAnswer =
  { success: true; preview: TotalsPreview } | { success: false; code: string };

const text = z.string().nullable();

const previewSchema = z.object({
  items: z.array(
    z
      .object({
        code: text,
        name: z.string(),
        unitName: z.string(),
        quantityDigits: z.number(),
        taxRateName: z.string(),
        listPrice: text,
        priceListName: text,
        unitPrice: text,
        net: text,
      })
      .nullable(),
  ),
  totals: z
    .object({
      net: z.string(),
      tax: z.string(),
      gross: z.string(),
      rates: z.array(
        z.object({
          taxRateId: z.string(),
          taxRateName: z.string(),
          net: z.string(),
          tax: z.string(),
        }),
      ),
    })
    .nullable(),
});

const refusalSchema = z.object({ error: z.string() });

export async function fetchPreview(
  input: PreviewTotalsInput,
  signal: AbortSignal,
): Promise<PreviewAnswer> {
  const response = await fetch("/api/quotes/preview", {
    method: "POST",
    signal,
    redirect: "error",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  const body: unknown = await response.json();
  return response.ok
    ? { success: true, preview: previewSchema.parse(body) }
    : { success: false, code: refusalSchema.parse(body).error };
}
