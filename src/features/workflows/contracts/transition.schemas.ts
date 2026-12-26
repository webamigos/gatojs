import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";

const MAX_NAME_LENGTH = 64;
const MAX_REASON_LENGTH = 1_000;

const nameSchema = z.string().max(MAX_NAME_LENGTH);

export const transitionInputSchema = z.object({
  recordId: idSchema,
  transition: nameSchema,
  from: nameSchema,
  reason: z.string().trim().max(MAX_REASON_LENGTH).optional(),
});

export type TransitionInput = z.infer<typeof transitionInputSchema>;

// WHY: no reason here; it can hold personal data, and events can go to webhooks.
export const statusTransitionEvent = z.object({
  workflow: z.string(),
  recordId: z.string(),
  statusChangeId: z.string(),
  transition: z.string(),
  from: z.string(),
  to: z.string(),
});

export type StatusTransition = z.infer<typeof statusTransitionEvent>;
