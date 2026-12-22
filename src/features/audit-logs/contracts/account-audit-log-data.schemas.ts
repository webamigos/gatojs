import { z } from "zod";

export const changedFieldsDataSchema = z.object({
  fields: z.array(z.string()).min(1),
});

export const passwordMethodDataSchema = z.object({
  method: z.enum(["change", "reset"]),
});

export const removedUserDataSchema = z.object({ userId: z.string().min(1) });
