import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";

export const TITLE_MAX_LENGTH = 200;

export const AMOUNT_MAX = 2_147_483_647;

const titleSchema = z.string().trim().min(1).max(TITLE_MAX_LENGTH);

const amountSchema = z.int().min(0).max(AMOUNT_MAX);

export const createRequestSchema = z.object({
  title: titleSchema,
  amount: amountSchema.default(0),
  number: z.string().optional(),
});

export const updateRequestSchema = z.object({
  id: idSchema,
  title: titleSchema,
  amount: amountSchema.optional(),
  version: recordVersionSchema,
});

export const deleteRequestSchema = z.object({ id: idSchema });

export type CreateRequestInput = z.input<typeof createRequestSchema>;

export type UpdateRequestInput = z.input<typeof updateRequestSchema>;
