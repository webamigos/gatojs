import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";

export const REASON_MAX_LENGTH = 1_000;

const MAX_NAME_LENGTH = 64;

const MAX_ROUND_LENGTH = 64;

const nameSchema = z.string().max(MAX_NAME_LENGTH);

export const reasonSchema = z
  .string()
  .trim()
  .max(REASON_MAX_LENGTH, "workflows.reason-too-long");

export const requiredReasonSchema = reasonSchema.min(
  1,
  "workflows.reason-required",
);

export const transitionInputSchema = z.object({
  recordId: idSchema,
  transition: nameSchema,
  from: nameSchema,
  reason: reasonSchema.optional(),
  round: z.string().max(MAX_ROUND_LENGTH).optional(),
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
