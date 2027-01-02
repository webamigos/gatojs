import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { contactText } from "./contact-text";
import { plannedFollowUpSchema } from "./follow-up.schemas";

export const ENTRY_KINDS = ["note", "call", "meeting", "email"] as const;
const ENTRY_TEXT_MAX = 5000;

export const entryKindSchema = z.enum(ENTRY_KINDS);
export const entryTextSchema = contactText(ENTRY_TEXT_MAX).min(1);

const entryFields = {
  kind: entryKindSchema,
  text: entryTextSchema,
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  companyId: idSchema.nullable(),
  personId: idSchema.nullable(),
};

function isAboutSomebody({
  companyId,
  personId,
}: {
  companyId: string | null;
  personId: string | null;
}): boolean {
  return companyId !== null || personId !== null;
}

export const addEntrySchema = z
  .strictObject({
    ...entryFields,
    followUp: plannedFollowUpSchema.optional(),
  })
  .refine(isAboutSomebody);

export const updateEntrySchema = z
  .strictObject({
    id: idSchema,
    version: recordVersionSchema,
    ...entryFields,
  })
  .refine(isAboutSomebody);

export const deleteEntrySchema = z.strictObject({
  id: idSchema,
  version: recordVersionSchema,
});

const CURSOR_SEPARATOR = "_";

export interface EntryCursor {
  occurredAt: Date;
  id: string;
}

export function writeCursor({ occurredAt, id }: EntryCursor): string {
  return [occurredAt.toISOString(), id].join(CURSOR_SEPARATOR);
}

const cursorSchema = z
  .string()
  .transform((text) => text.split(CURSOR_SEPARATOR))
  .pipe(z.tuple([z.iso.datetime(), idSchema]))
  .transform(([moment, id]) => ({ occurredAt: new Date(moment), id }));

export const listEntriesSchema = z.union([
  z.strictObject({ companyId: idSchema, cursor: cursorSchema.optional() }),
  z.strictObject({ personId: idSchema, cursor: cursorSchema.optional() }),
]);

export type AddEntryInput = z.input<typeof addEntrySchema>;
export type UpdateEntryInput = z.input<typeof updateEntrySchema>;
export type ListEntriesInput = z.input<typeof listEntriesSchema>;
