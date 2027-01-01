import { z } from "zod";
import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events";

export const events = defineEvents({
  "contacts.company-created": z.object({ companyId: z.string() }),
  "contacts.company-updated": z.object({
    companyId: z.string(),
    changedFields: z.array(z.string()),
  }),
  "contacts.company-archived": archiveEvent,
  "contacts.company-restored": archiveEvent,
});
