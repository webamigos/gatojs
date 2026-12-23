import { z } from "zod";
import { CALL_OUTCOMES } from "@/shared/lib/call-log/call-record";
import { idSchema } from "@/shared/lib/ids";

export const outcomeFilterSchema = z.enum(CALL_OUTCOMES).nullable().catch(null);

export const callListSchema = z.object({
  apiKeyId: idSchema,
  outcome: outcomeFilterSchema,
  cursor: idSchema.nullish(),
});
