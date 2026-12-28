import { z } from "zod";
import { REASON_MAX_LENGTH } from "./transition-reason";

export const IMPORTED_AUTHOR_MAX_LENGTH = 200;

const NUL = "\u0000";

function isStorable(text: string): boolean {
  return !text.includes(NUL) && text.isWellFormed();
}

function importedText(maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength)
    .refine(isStorable)
    .transform((text) => (text === "" ? null : text));
}

export const importedChangeSchema = z.object({
  from: z.string().nullable(),
  to: z.string(),
  transition: z.string().optional(),
  reason: importedText(REASON_MAX_LENGTH).optional(),
  at: z.date(),
  author: importedText(IMPORTED_AUTHOR_MAX_LENGTH).nullable(),
});

export const importedHistorySchema = z.array(importedChangeSchema).min(1);

export type ParsedImportedChange = z.output<typeof importedChangeSchema>;
