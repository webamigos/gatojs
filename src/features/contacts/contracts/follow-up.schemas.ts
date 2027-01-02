import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { isCalendarDay } from "@/shared/lib/timezone";
import { contactText, optionalContactText } from "./contact-text";

const NOTE_MAX = 500;
const REASON_NAME_MAX = 60;
const REASONS_AT_ONCE_MAX = 10;

export const FOLLOW_UP_OUTCOMES = ["done", "cancelled"] as const;
export const followUpOutcomeSchema = z.enum(FOLLOW_UP_OUTCOMES);

const daySchema = z.string().refine(isCalendarDay);

// WHY: without an assignee the follow-up is for the person who adds it, and null means nobody.
export const plannedFollowUpSchema = z.strictObject({
  dueOn: daySchema,
  reasonId: idSchema.nullable(),
  note: optionalContactText(NOTE_MAX),
  assigneeId: idSchema.nullable().optional(),
});

export const addFollowUpSchema = plannedFollowUpSchema
  .extend({ companyId: idSchema.nullable(), personId: idSchema.nullable() })
  .refine(({ companyId, personId }) => companyId !== null || personId !== null);

export const updateFollowUpSchema = plannedFollowUpSchema.extend({
  id: idSchema,
  version: recordVersionSchema,
  assigneeId: idSchema.nullable(),
});

export const nextFollowUpSchema = z.strictObject({
  dueOn: daySchema,
  note: optionalContactText(NOTE_MAX),
});

const reasonNameSchema = contactText(REASON_NAME_MAX).min(1);

export const saveFollowUpReasonSchema = z.strictObject({
  id: idSchema.optional(),
  name: reasonNameSchema,
});

export const addFollowUpReasonsSchema = z.strictObject({
  names: z.array(reasonNameSchema).min(1).max(REASONS_AT_ONCE_MAX),
});

export const deleteFollowUpReasonSchema = z.strictObject({ id: idSchema });

export type PlannedFollowUp = z.output<typeof plannedFollowUpSchema>;
export type PlannedFollowUpInput = z.input<typeof plannedFollowUpSchema>;
export type NextFollowUpInput = z.input<typeof nextFollowUpSchema>;
