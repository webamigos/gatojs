import { z } from "zod";
import { offsetWindowFields } from "@/shared/lib/list/offset-window";

export const uploadListInputSchema = z.object(offsetWindowFields);

export const uploadListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.string(),
      size: z.number().int(),
      purpose: z.string(),
      createdAt: z.iso.datetime(),
      uploadedBy: z.string().nullable(),
    }),
  ),
  hasMore: z.boolean(),
});

export type UploadList = z.output<typeof uploadListSchema>;
