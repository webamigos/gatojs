import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";

export const archiveInputSchema = z.object({
  recordId: idSchema,
  // WHY: Postgres refuses a text with a null character. The length has its own message, so
  // checkArchiveReason checks it.
  reason: z
    .string()
    .refine((text) => !text.includes("\u0000"))
    .optional(),
});

export type ArchiveInput = z.infer<typeof archiveInputSchema>;

// WHY: no reason here; it can hold personal data, and events can go to webhooks.
export const archiveEvent = z.object({ recordId: z.string() });

export interface ArchivedRecord {
  recordId: string;
}
