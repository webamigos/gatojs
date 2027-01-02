import { z } from "zod";

// WHY: a sent version keeps its own copy, so a later change in contacts never changes what the
// customer got.
export const buyerSchema = z.object({
  name: z.string(),
  identifierValue: z.string().nullable(),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  person: z
    .object({ name: z.string(), email: z.string().nullable() })
    .nullable(),
});

export type Buyer = z.infer<typeof buyerSchema>;
