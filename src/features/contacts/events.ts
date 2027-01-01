import { z } from "zod";
import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events";

const personEvent = z.object({ personId: z.string() });
const linkEvent = z.object({ companyId: z.string(), personId: z.string() });
const groupEvent = z.object({ groupId: z.string() });

export const events = defineEvents({
  "contacts.company-created": z.object({ companyId: z.string() }),
  "contacts.company-updated": z.object({
    companyId: z.string(),
    changedFields: z.array(z.string()),
  }),
  "contacts.company-archived": archiveEvent,
  "contacts.company-restored": archiveEvent,
  "contacts.person-created": personEvent,
  "contacts.person-updated": personEvent.extend({
    changedFields: z.array(z.string()),
  }),
  "contacts.person-archived": archiveEvent,
  "contacts.person-restored": archiveEvent,
  "contacts.person-linked": linkEvent,
  "contacts.person-unlinked": linkEvent,
  "contacts.person-erased": personEvent,
  "contacts.group-saved": groupEvent,
  "contacts.group-deleted": groupEvent,
});
