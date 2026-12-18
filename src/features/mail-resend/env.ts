import { blankAsUndefined, requiredForProvider } from "@gatojs/env";
import { z } from "zod";

const keyRequiredForResend = requiredForProvider("MAIL_PROVIDER", "resend", [
  "RESEND_API_KEY",
]);

// WHY: MAIL_PROVIDER belongs to the core schema; reading it through a second object schema would not merge.
const providerRule = z
  .unknown()
  .superRefine((source, context) =>
    keyRequiredForResend(source as Record<string, unknown>, context),
  )
  .overwrite(() => ({}));

export const envSchema = z.intersection(
  z.object({ RESEND_API_KEY: blankAsUndefined(z.string().optional()) }),
  providerRule,
);

export function readMailResendEnv(
  source: Record<string, string | undefined> = process.env,
): { apiKey: string } {
  const apiKey = source.RESEND_API_KEY?.trim();
  if (apiKey === undefined || apiKey === "") {
    throw new Error("RESEND_API_KEY is not set");
  }
  return { apiKey };
}
