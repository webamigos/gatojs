import { z } from "zod";
import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events";

const quoteVersion = z.object({
  quoteId: z.string(),
  number: z.string(),
  versionId: z.string(),
  versionNumber: z.number(),
});

export const events = defineEvents({
  "quotes.created": quoteVersion,
  "quotes.draft-updated": quoteVersion,
  "quotes.archived": archiveEvent,
  "quotes.restored": archiveEvent,
  "quotes.settings-changed": z.object({ changedFields: z.array(z.string()) }),
});
