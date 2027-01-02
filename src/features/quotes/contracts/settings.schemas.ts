import { z } from "zod";
import { locales } from "@/i18n/locales.generated";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { discountSchema } from "./quote.schemas";
import { optionalText } from "./quote-text";

const MAX_VALID_DAYS = 365;
const MAX_LINK_DAYS = 3650;
const CONSENT_MAX = 2000;

export const updateSettingsSchema = z.strictObject({
  version: recordVersionSchema.nullable(),
  approvalsOn: z.boolean(),
  maxDiscountPercent: discountSchema,
  validForDays: z.int().min(1).max(MAX_VALID_DAYS),
  linkDaysAfterEnd: z.int().min(0).max(MAX_LINK_DAYS),
  consentText: z.partialRecord(z.enum(locales), optionalText(CONSENT_MAX)),
});

export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
export type SettingsValues = Omit<
  z.output<typeof updateSettingsSchema>,
  "version"
>;
