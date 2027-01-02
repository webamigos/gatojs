import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";

export const sendQuoteSchema = z.strictObject({
  versionId: idSchema,
  version: recordVersionSchema,
});

export const quoteLinksSchema = z.strictObject({ versionId: idSchema });

export type SendQuoteInput = z.input<typeof sendQuoteSchema>;
export type QuoteLinksInput = z.input<typeof quoteLinksSchema>;
