import { z } from "zod";

export const TITLE_MAX_LENGTH = 200;

export const createRequestSchema = z.object({
  title: z.string().trim().min(1).max(TITLE_MAX_LENGTH),
  number: z.string().optional(),
});

export type CreateRequestInput = z.input<typeof createRequestSchema>;
