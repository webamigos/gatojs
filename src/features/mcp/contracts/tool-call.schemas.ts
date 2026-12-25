import { z } from "zod";

export const toolCallSchema = z.object({
  method: z.literal("tools/call"),
  params: z.object({ name: z.string() }).optional().catch(undefined),
});
