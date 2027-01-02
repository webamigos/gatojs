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
  "catalog.product-archived": archiveEvent,
  "catalog.product-restored": archiveEvent,
  "catalog.variant-archived": archiveEvent,
  "catalog.variant-restored": archiveEvent,
});
