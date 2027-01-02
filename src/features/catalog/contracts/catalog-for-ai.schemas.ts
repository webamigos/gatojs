import { z } from "zod";
import { MAX_SEARCH_LENGTH } from "@/shared/lib/list/search-limit";
import { offsetWindowFields } from "@/shared/lib/list/offset-window";
import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";

export const findProductsInputSchema = z.object({
  ...offsetWindowFields,
  search: z
    .string()
    .trim()
    .min(1)
    .max(MAX_SEARCH_LENGTH)
    .optional()
    .describe("Part of the name or of the code"),
});

export const foundProductsSchema = z.object({
  items: z.array(
    z.object({
      variantId: z.string(),
      code: z.string(),
      name: z.string(),
      unit: z.string(),
    }),
  ),
  hasMore: z.boolean(),
});

export const findPriceInputSchema = z.object({
  variantId: z.string().describe("The variantId from the search for products"),
  companyId: z
    .string()
    .optional()
    .describe(
      "The id of a company from contacts. Its group can have prices of its own",
    ),
  quantity: z
    .string()
    .default("1")
    .describe("A number as text, for example 2.5"),
  day: calendarDaySchema.optional().describe("YYYY-MM-DD, today when left out"),
  currency: z
    .string()
    .optional()
    .describe(
      "Three letters, for example EUR. The currency of the catalog when left out",
    ),
});

export const readPriceSchema = z.object({
  price: z
    .object({
      unitPrice: z.string(),
      currency: z.string(),
      priceListName: z.string(),
    })
    .nullable(),
});

export type FindProductsInput = z.output<typeof findProductsInputSchema>;
export type FoundProducts = z.output<typeof foundProductsSchema>;
export type FindPriceInput = z.output<typeof findPriceInputSchema>;
export type ReadPrice = z.output<typeof readPriceSchema>;
