import { z } from "zod";

export const toolCallBodySchema = z.object({
  call: z.object({
    method: z.literal("tools/call"),
    params: z.object({ name: z.string() }).optional().catch(undefined),
  }),
});
