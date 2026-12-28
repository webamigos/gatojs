import { z } from "zod";
import { REASON_MAX_LENGTH } from "./transition-reason";

export const IMPORTED_AUTHOR_MAX_LENGTH = 200;

export const IMPORTED_HISTORY_MAX_CHANGES = 1_000;

export const IMPORTED_EARLIEST_DATE = new Date("1900-01-01T00:00:00.000Z");

const BIDI_CONTROL = /[\u202A-\u202E\u2066-\u2069]/u;

const ANY_CONTROL = /\p{Cc}/u;

const CONTROL_OTHER_THAN_LINE_BREAK_OR_TAB = /[^\P{Cc}\n\t]/u;

function storableWithout(forbidden: RegExp) {
  return (text: string): boolean =>
    text.isWellFormed() && !forbidden.test(text) && !BIDI_CONTROL.test(text);
}

function importedText(maxLength: number, forbidden: RegExp) {
  return z
    .string()
    .trim()
    .max(maxLength)
    .refine(storableWithout(forbidden))
    .transform((text) => (text === "" ? null : text));
}

export const importedChangeSchema = z.object({
  from: z.string().nullable(),
  to: z.string(),
  transition: z.string().optional(),
  reason: importedText(
    REASON_MAX_LENGTH,
    CONTROL_OTHER_THAN_LINE_BREAK_OR_TAB,
  ).optional(),
  at: z.date().min(IMPORTED_EARLIEST_DATE),
  author: importedText(IMPORTED_AUTHOR_MAX_LENGTH, ANY_CONTROL).nullable(),
});

export const importedHistorySchema = z
  .array(importedChangeSchema)
  .min(1)
  .max(IMPORTED_HISTORY_MAX_CHANGES);

export type ParsedImportedChange = z.output<typeof importedChangeSchema>;
