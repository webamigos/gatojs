import { z } from "zod";
import { offsetWindowFields } from "@/shared/lib/list/offset-window";
import { isCalendarDay } from "@/shared/lib/timezone";
import { textSchema } from "./filter-values";

const daySchema = z.iso.date().refine(isCalendarDay);

export const auditEntryListInputSchema = z
  .object({
    ...offsetWindowFields,
    action: textSchema
      .optional()
      .describe("Only this action, for example member.invited"),
    from: daySchema
      .optional()
      .describe("First day, YYYY-MM-DD in the timezone of the organization"),
    to: daySchema
      .optional()
      .describe(
        "Last day, included, YYYY-MM-DD in the timezone of the organization",
      ),
  })
  .refine(
    ({ from, to }) => from === undefined || to === undefined || from <= to,
    { error: "from must not be later than to" },
  );

export const auditEntryListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      createdAt: z.iso.datetime(),
      action: z.string(),
      entityType: z.string(),
      entityId: z.string().nullable(),
      actor: z.string(),
    }),
  ),
  hasMore: z.boolean(),
});

export type AuditEntryListInput = z.output<typeof auditEntryListInputSchema>;
export type AuditEntryList = z.output<typeof auditEntryListSchema>;
