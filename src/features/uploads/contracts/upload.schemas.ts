import { z } from "zod";

const MAX_FILE_NAME_LENGTH = 255;

const NAME_WITHOUT_CONTROL_CHARACTERS = /^\P{Cc}+$/u;

export const fileNameSchema = z
  .string()
  .regex(NAME_WITHOUT_CONTROL_CHARACTERS)
  // WHY: max() of Zod counts characters outside the BMP once, the limit counts
  // them as length does.
  .refine((name) => name.length <= MAX_FILE_NAME_LENGTH);

export const purposeSchema = z.string().min(1);

export const uploadFormSchema = z.object({
  file: z
    .instanceof(File)
    .refine((file) => fileNameSchema.safeParse(file.name).success),
  purpose: purposeSchema,
});

const encodedFileNameSchema = z
  .string()
  .transform((encoded, context) => {
    try {
      return decodeURIComponent(encoded);
    } catch {
      context.addIssue("The file name is not percent-encoded correctly");
      return z.NEVER;
    }
  })
  .pipe(fileNameSchema);

export const rawUploadSchema = z.object({
  contentType: z.literal("application/octet-stream"),
  fileName: encodedFileNameSchema,
  purpose: purposeSchema,
});
