import { allOrNone } from "@gatojs/env";
import { z } from "zod";

const SES_MAX_MAIL_MESSAGE_BYTES = 28_000_000;

const REGION_REQUIRED_MESSAGE =
  'SES_REGION or AWS_REGION is required when MAIL_PROVIDER is "ses"';
const MESSAGE_SIZE_CAP_MESSAGE = `MAIL_MAX_MESSAGE_BYTES must be at most ${SES_MAX_MAIL_MESSAGE_BYTES} when MAIL_PROVIDER is "ses": Amazon SES counts the encoded message`;

const awsCredentialsRule = allOrNone(
  ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"],
  "AWS credentials",
);

function setValue(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function sesSelected(env: Record<string, unknown>): boolean {
  return setValue(env.MAIL_PROVIDER)?.toLowerCase() === "ses";
}

function exceedsSesMessageCap(value: unknown): boolean {
  return Number(value) > SES_MAX_MAIL_MESSAGE_BYTES;
}

function addIssue(ctx: z.RefinementCtx, name: string, message: string) {
  ctx.addIssue({ code: "custom", path: [name], message });
}

function mailSesRules(env: Record<string, unknown>, ctx: z.RefinementCtx) {
  if (!sesSelected(env)) {
    return;
  }
  if (
    setValue(env.SES_REGION) === undefined &&
    setValue(env.AWS_REGION) === undefined
  ) {
    addIssue(ctx, "SES_REGION", REGION_REQUIRED_MESSAGE);
  }
  awsCredentialsRule(env, ctx);
  if (exceedsSesMessageCap(env.MAIL_MAX_MESSAGE_BYTES)) {
    addIssue(ctx, "MAIL_MAX_MESSAGE_BYTES", MESSAGE_SIZE_CAP_MESSAGE);
  }
}

const optionalText = z.string().optional();

// WHY: the rules read the raw variables, so MAIL_PROVIDER and MAIL_MAX_MESSAGE_BYTES stay
// core fields; the empty output merges with the core object (the rawMailRules pattern).
const rawMailSesRules = z
  .unknown()
  .superRefine((source, ctx) =>
    mailSesRules(source as Record<string, unknown>, ctx),
  )
  .overwrite(() => ({}));

export const envSchema = z.intersection(
  z.object({
    SES_REGION: optionalText,
    SES_CONFIGURATION_SET: optionalText,
    AWS_REGION: optionalText,
  }),
  rawMailSesRules,
);

export function readMailSesEnv(
  source: Record<string, string | undefined> = process.env,
): { region: string; configurationSet: string | undefined } {
  const region = setValue(source.SES_REGION) ?? setValue(source.AWS_REGION);
  if (region === undefined) {
    throw new Error(REGION_REQUIRED_MESSAGE);
  }
  return {
    region,
    configurationSet: setValue(source.SES_CONFIGURATION_SET),
  };
}
