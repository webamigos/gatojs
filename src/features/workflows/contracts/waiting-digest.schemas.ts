import { z } from "zod";

export const waitingDigestPropsSchema = z.object({
  total: z.number().int().nullable(),
  records: z.array(
    z.object({
      kind: z.string(),
      label: z.string(),
      days: z.number().int(),
      url: z.string(),
    }),
  ),
  incomplete: z.boolean(),
  listUrl: z.string(),
});

export type WaitingDigestProps = z.output<typeof waitingDigestPropsSchema>;
