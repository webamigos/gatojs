import { z } from "zod";
import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events";

const changedFields = z.array(z.string());

export const events = defineEvents({
  "catalog.dictionary-changed": z.object({
    kind: z.enum(["unit", "tax-rate"]),
    change: z.enum(["added", "changed", "deleted", "archived"]),
    id: z.string(),
  }),
  "catalog.settings-changed": z.object({ changedFields }),
  "catalog.product-created": z.object({ productId: z.string() }),
  "catalog.product-updated": z.object({
    productId: z.string(),
    changedFields,
  }),
  "catalog.costs-changed": z.object({ productId: z.string() }),
  "catalog.product-archived": archiveEvent,
  "catalog.product-restored": archiveEvent,
  "catalog.variant-archived": archiveEvent,
  "catalog.variant-restored": archiveEvent,
  "catalog.price-list-saved": z.object({
    priceListId: z.string(),
    change: z.enum(["added", "changed"]),
    changedFields,
  }),
  "catalog.prices-changed": z.object({
    priceListId: z.string(),
    changedPrices: z.number(),
  }),
  "catalog.price-list-archived": archiveEvent,
  "catalog.price-list-restored": archiveEvent,
});
