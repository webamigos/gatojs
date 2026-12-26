import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";

export const TITLE_MAX_LENGTH = 200;

export const createRequestSchema = z.object({
  title: z.string().trim().min(1).max(TITLE_MAX_LENGTH),
  number: z.string().optional(),
});

export const deleteRequestSchema = z.object({ id: idSchema });

export type CreateRequestInput = z.input<typeof createRequestSchema>;
