import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { isStorableReason } from "./archive-reason";

export const archiveInputSchema = z.object({
  recordId: idSchema,
  // WHY: the length has its own message, so checkArchiveReason checks it.
  reason: z.string().refine(isStorableReason).optional(),
});

export type ArchiveInput = z.infer<typeof archiveInputSchema>;

// WHY: no reason here; it can hold personal data, and events can go to webhooks.
export const archiveEvent = z.object({ recordId: z.string() });

export interface ArchivedRecord {
  recordId: string;
}
