import { z } from "zod";
import { locales } from "@/i18n/locales.generated";
import { idSchema } from "@/shared/lib/ids";
import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";
import { optionalText, requiredText } from "./quote-text";

const NAME_MAX = 100;
const EMAIL_MAX = 254;
const COMMENT_MAX = 2000;

export const answerKindSchema = z.enum(["accepted", "rejected"]);

const person = {
  firstName: requiredText(NAME_MAX),
  lastName: requiredText(NAME_MAX),
};

const comment = optionalText(COMMENT_MAX);

const visitor = { token: z.string(), locale: z.enum(locales) };

export const answerQuoteSchema = z.discriminatedUnion("answer", [
  z.strictObject({
    ...visitor,
    ...person,
    answer: z.literal("accepted"),
    email: requiredText(EMAIL_MAX).pipe(z.email()),
    consent: z.literal(true),
  }),
  z.strictObject({ ...visitor, answer: z.literal("rejected"), comment }),
]);

export const recordAnswerSchema = z
  .strictObject({
    versionId: idSchema,
    answer: answerKindSchema,
    day: calendarDaySchema,
    firstName: optionalText(NAME_MAX),
    lastName: optionalText(NAME_MAX),
    comment,
  })
  .superRefine((value, { addIssue }) => {
    for (const field of ["firstName", "lastName"] as const) {
      if (value.answer === "accepted" && value[field] === null) {
        addIssue({ code: "custom", path: [field] });
      }
    }
  });

export type AnswerQuoteInput = z.input<typeof answerQuoteSchema>;
export type AnswerQuoteValues = z.output<typeof answerQuoteSchema>;
export type RecordAnswerInput = z.input<typeof recordAnswerSchema>;
export type RecordAnswerValues = z.output<typeof recordAnswerSchema>;
