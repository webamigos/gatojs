import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";

const KEEP_MONTHS_MIN = 1;
const KEEP_MONTHS_MAX = 120;

export const updateSettingsSchema = z.strictObject({
  version: recordVersionSchema.nullable(),
  keepMonths: z.int().min(KEEP_MONTHS_MIN).max(KEEP_MONTHS_MAX),
});
