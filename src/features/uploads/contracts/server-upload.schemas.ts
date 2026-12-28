import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { fileNameSchema, purposeSchema } from "./upload.schemas";

const uploadStreamSchema = z.object({
  stream: z
    .instanceof(ReadableStream<Uint8Array>)
    .refine((stream) => !stream.locked),
  size: z.number().int().nonnegative(),
});

export const saveUploadSchema = z.object({
  purpose: purposeSchema,
  fileName: fileNameSchema,
  content: z.union([z.instanceof(Uint8Array), uploadStreamSchema]),
  id: idSchema.optional(),
});
