import { z } from "zod";
import { transitionInputSchema } from "@/features/workflows/contracts/transition.schemas";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";

export const STATUS_CHANGES = [
  "confirm",
  "submit",
  "approve",
  "return",
  "withdraw",
  "reopen",
] as const;

// WHY: the version says which amounts the person saw, so nobody confirms or submits the draft that
// a colleague saved a moment ago.
export const changeStatusSchema = transitionInputSchema.extend({
  transition: z.enum(STATUS_CHANGES),
  version: recordVersionSchema,
});

export type ChangeStatusInput = z.input<typeof changeStatusSchema>;
