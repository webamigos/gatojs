import { blankAsUndefined } from "@gatojs/env";
import { z } from "zod";

const MIN_ENVELOPE_BYTES = 65_536;
const ENVELOPE_TOO_SMALL = `webhooks: JOBS_MAX_ENVELOPE_BYTES must be at least ${MIN_ENVELOPE_BYTES}`;

// WHY: the jobs module owns this variable and reports a value that is not a number.
export const envSchema = z
  .object({
    JOBS_MAX_ENVELOPE_BYTES: blankAsUndefined(
      z
        .string()
        .refine((value) => !(Number(value) < MIN_ENVELOPE_BYTES), {
          error: ENVELOPE_TOO_SMALL,
        })
        .optional(),
    ),
  })
  .transform(() => ({}));
