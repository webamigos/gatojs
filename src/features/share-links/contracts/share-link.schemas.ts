import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";

export const revokeShareLinkSchema = z.object({ id: idSchema });

export type RevokeShareLinkInput = z.input<typeof revokeShareLinkSchema>;

export const openingSchema = z.object({
  token: z.string().max(200),
  target: z.string().max(200),
});
