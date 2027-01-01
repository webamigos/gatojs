import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { optionalDecimalSchema } from "@/shared/lib/numbers/decimal-schemas";

const CURRENCIES: ReadonlySet<string> = new Set(
  Intl.supportedValuesOf("currency"),
);

export const currencySchema = z
  .string()
  .refine((currency) => CURRENCIES.has(currency));

export const marginPercentSchema = optionalDecimalSchema({
  integerDigits: 2,
  fractionDigits: 2,
}).nullable();

export const updateSettingsSchema = z.object({
  version: recordVersionSchema.nullable(),
  currency: currencySchema,
  defaultTaxRateId: idSchema.nullable(),
  defaultUnitId: idSchema.nullable(),
  defaultMinMarginPercent: marginPercentSchema.optional(),
});

export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
