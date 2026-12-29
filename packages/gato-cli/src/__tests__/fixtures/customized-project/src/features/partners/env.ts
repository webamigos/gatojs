import { z } from "zod";

export const envSchema = z.object({
  PARTNERS_REGION: z.string().default("eu"),
});
