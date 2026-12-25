import { z } from "zod";

export const invoiceIssuedPropsSchema = z.object({ number: z.string() });

export const invoiceOverduePropsSchema = z.object({
  number: z.string(),
  days: z.number().int().positive(),
});
