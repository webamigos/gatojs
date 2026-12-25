import { z } from "zod";
import { offsetWindowFields } from "@/shared/lib/list/offset-window";

export const memberDirectoryInputSchema = z.object(offsetWindowFields);

export const memberDirectorySchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      role: z.string(),
      suspended: z.boolean(),
    }),
  ),
  hasMore: z.boolean(),
});

export type MemberDirectory = z.output<typeof memberDirectorySchema>;
