import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { entryKindSchema, entryTextSchema } from "./entry.schemas";
import { followUpOutcomeSchema, nextFollowUpSchema } from "./follow-up.schemas";

export const closeFollowUpSchema = z
  .strictObject({
    id: idSchema,
    version: recordVersionSchema,
    outcome: followUpOutcomeSchema,
    entry: z
      .strictObject({ kind: entryKindSchema, text: entryTextSchema })
      .optional(),
    next: nextFollowUpSchema.optional(),
  })
  .refine(
    ({ outcome, entry, next }) =>
      outcome === "done" || (entry === undefined && next === undefined),
  );

export type CloseFollowUpInput = z.input<typeof closeFollowUpSchema>;
