import { z } from "zod";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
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
  "quotes.version-created": quoteVersion,
  "quotes.draft-updated": quoteVersion,
  // WHY: optional, because the engine of workflows knows only the fields of a transition.
  "quotes.status-changed": statusTransitionEvent.extend(
    quoteVersion
      .pick({ quoteId: true, number: true, versionNumber: true })
      .partial().shape,
  ),
  "quotes.sent": quoteVersion,
  "quotes.accepted": quoteVersion.extend({
    net: z.string(),
    gross: z.string(),
    currency: z.string(),
  }),
  "quotes.rejected": quoteVersion,
  "quotes.expired": quoteVersion,
  "quotes.archived": archiveEvent,
  "quotes.restored": archiveEvent,
  "quotes.settings-changed": z.object({ changedFields: z.array(z.string()) }),
});
