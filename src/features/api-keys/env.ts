import {
  boundedInteger,
  EXAMPLE_VALUE_REFUSED_MESSAGE,
  refusesExampleValues,
  targetEnvOrUndefined,
} from "@gatojs/env";
import { z } from "zod";

const PEPPER_MIN_LENGTH = 32;
const EXAMPLE_API_KEY_PEPPER = "dev-only-api-key-pepper-change-me-0123456789";

export const envSchema = z
  .object({
    API_KEY_PEPPER: z.string().min(PEPPER_MIN_LENGTH),
    API_RATE_LIMIT_PER_MINUTE: boundedInteger({
      min: 1,
      max: 100_000,
      fallback: 300,
    }),
    NODE_ENV: z.string().optional(),
    TARGET_ENV: z.string().optional(),
  })
  .refine(
    (value) =>
      !refusesExampleValues(targetEnvOrUndefined(value)) ||
      value.API_KEY_PEPPER !== EXAMPLE_API_KEY_PEPPER,
    {
      path: ["API_KEY_PEPPER"],
      message: EXAMPLE_VALUE_REFUSED_MESSAGE,
    },
  )
  .transform(({ API_KEY_PEPPER, API_RATE_LIMIT_PER_MINUTE }) => ({
    API_KEY_PEPPER,
    API_RATE_LIMIT_PER_MINUTE,
  }));

export type ApiKeysEnv = z.output<typeof envSchema>;
