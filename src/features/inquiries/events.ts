import { z } from "zod";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events";
import { FORM_CHANGES } from "./contracts/form-change";

export const events = defineEvents({
  "inquiries.form-changed": z.object({
    formId: z.string(),
    change: z.enum(FORM_CHANGES),
  }),
  "inquiries.received": z.object({
    inquiryId: z.string(),
    formId: z.string(),
  }),
  "inquiries.status-changed": statusTransitionEvent,
  "inquiries.assigned": z.object({
    inquiryId: z.string(),
    ownerId: z.string().nullable(),
  }),
  "inquiries.note-saved": z.object({ inquiryId: z.string() }),
  "inquiries.contact-linked": z.object({
    inquiryId: z.string(),
    personId: z.string(),
    companyId: z.string().nullable(),
  }),
  "inquiries.settings-changed": z.object({ keepMonths: z.number() }),
});
