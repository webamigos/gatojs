import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "uploads.created": z.object({
    uploadId: z.string(),
    purpose: z.string(),
    mimeType: z.string(),
    size: z.number().int().nonnegative(),
  }),
  "uploads.deleted": z.object({ uploadId: z.string() }),
});
