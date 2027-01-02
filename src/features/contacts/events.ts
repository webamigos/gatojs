import { z } from "zod";
import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events";

const personEvent = z.object({ personId: z.string() });
const linkEvent = z.object({ companyId: z.string(), personId: z.string() });
const entryEvent = z.object({
  entryId: z.string(),
  companyId: z.string().nullable(),
  personId: z.string().nullable(),
});
const followUpEvent = z.object({
  followUpId: z.string(),
  companyId: z.string().nullable(),
  personId: z.string().nullable(),
});
const reasonEvent = z.object({ reasonId: z.string() });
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
  "contacts.entry-added": entryEvent.extend({ kind: z.string() }),
  "contacts.entry-updated": entryEvent.extend({
    changedFields: z.array(z.string()),
  }),
  "contacts.entry-deleted": entryEvent,
  "contacts.follow-up-added": followUpEvent,
  "contacts.follow-up-updated": followUpEvent.extend({
    changedFields: z.array(z.string()),
  }),
  "contacts.follow-up-closed": followUpEvent.extend({ outcome: z.string() }),
  "contacts.follow-up-reason-saved": reasonEvent,
  "contacts.follow-up-reason-deleted": reasonEvent,
  "contacts.group-saved": groupEvent,
  "contacts.group-deleted": groupEvent,
});
