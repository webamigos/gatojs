import { z } from "zod";
import { isStorableReason } from "@/shared/lib/archive/archive-reason";
import { idSchema } from "@/shared/lib/ids";

const MAX_NAME_LENGTH = 64;

const MAX_ROUND_LENGTH = 64;

const nameSchema = z.string().max(MAX_NAME_LENGTH);

export const transitionInputSchema = z.object({
  recordId: idSchema,
  transition: nameSchema,
  from: nameSchema,
  // WHY: a length has its own message, so the engine checks the reason and the size of the values.
  reason: z.string().trim().refine(isStorableReason).optional(),
  values: z.record(nameSchema, z.unknown()).optional(),
  round: z.string().max(MAX_ROUND_LENGTH).optional(),
});

export type TransitionInput = z.infer<typeof transitionInputSchema>;

// WHY: no reason and no values here; they can hold personal data, and events can go to webhooks.
export const statusTransitionEvent = z.object({
  workflow: z.string(),
  recordId: z.string(),
  statusChangeId: z.string(),
  transition: z.string(),
  from: z.string(),
  to: z.string(),
});

export type StatusTransition = z.infer<typeof statusTransitionEvent>;
