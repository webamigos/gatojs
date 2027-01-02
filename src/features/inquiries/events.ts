import { z } from "zod";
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
});
