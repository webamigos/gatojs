import { z } from "zod";
import {
  blankAsUndefined,
  boundedInteger,
  flag,
  flagDefaultingTo,
  httpUrl,
  redisUrl,
} from "./fragments";
import { logFormatField, logLevelField } from "./logging";
import { MAIL_TRANSPORT_ID_PATTERN, smtpMailRules } from "./mail";
import {
  EXAMPLE_VALUE_REFUSED_MESSAGE,
  nodeEnvField,
  refusesExampleValues,
  targetEnvField,
  withResolvedTargetEnv,
} from "./target-env";

const SECRET_MIN_LENGTH = 32;
const DEFAULT_SMTP_PORT = 587;
const MAX_PORT = 65535;
const MIN_IMPERSONATION_SESSION_SECONDS = 60;
const MAX_IMPERSONATION_SESSION_SECONDS = 28800;
const DEFAULT_IMPERSONATION_SESSION_SECONDS = 1800;
const MAX_MAIL_MESSAGE_BYTES = 41_943_040;
const DEFAULT_MAIL_MAX_MESSAGE_BYTES = 10_485_760;
const MAX_CALL_LOG_RETENTION_DAYS = 365;
const DEFAULT_CALL_LOG_RETENTION_DAYS = 30;
const MAIL_TRANSPORT_ID_MESSAGE =
  'must be a mail transport id: lowercase letters, digits and "-", 2 to 32 characters, starting with a letter';
const REDIS_URL_SCHEME_MESSAGE = "must be a redis:// or rediss:// URL";

export const EXAMPLE_BETTER_AUTH_SECRET =
  "change-me-to-a-random-string-of-at-least-32-chars";

function optionalString() {
  return blankAsUndefined(z.string().optional());
}

function optionalRedisUrl() {
  return blankAsUndefined(
    z
      .string()
      .refine(
        (value) => redisUrl().safeParse(value).success,
        REDIS_URL_SCHEME_MESSAGE,
      )
      .optional(),
  );
}

function mailProvider() {
  return blankAsUndefined(
    z
      .string()
      .transform((value) => value.trim().toLowerCase())
      .pipe(
        z.string().regex(MAIL_TRANSPORT_ID_PATTERN, MAIL_TRANSPORT_ID_MESSAGE),
      )
      .optional(),
  );
}

function smtpPort() {
  return blankAsUndefined(
    z.coerce.number().int().min(1).max(MAX_PORT).default(DEFAULT_SMTP_PORT),
  );
}

// WHY: the mail rules read the raw variables: parsed SMTP_PORT and SMTP_SECURE have
// defaults, which must not count as set next to SMTP_URL. The empty output merges
// with the parsed object, and overwrite runs even when a rule reported an issue.
const rawMailRules = z
  .unknown()
  .superRefine((source, ctx) =>
    smtpMailRules(source as Record<string, unknown>, ctx),
  )
  .overwrite(() => ({}));

const coreEnvFields = z.object({
  NODE_ENV: nodeEnvField(),
  TARGET_ENV: targetEnvField(),
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z
    .string()
    .refine((value) => value.trim().length >= SECRET_MIN_LENGTH, {
      message: `at least ${SECRET_MIN_LENGTH} characters, no leading or trailing spaces`,
    }),
  APP_URL: httpUrl(),
  MAIL_PROVIDER: mailProvider(),
  SMTP_URL: optionalString(),
  SMTP_HOST: optionalString(),
  SMTP_PORT: smtpPort(),
  SMTP_USER: optionalString(),
  SMTP_PASS: optionalString(),
  SMTP_SECURE: flag(),
  EMAIL_FROM: z.string().min(1),
  MAIL_MAX_MESSAGE_BYTES: boundedInteger({
    min: 1,
    max: MAX_MAIL_MESSAGE_BYTES,
    fallback: DEFAULT_MAIL_MAX_MESSAGE_BYTES,
  }),
  AUTH_PUBLIC_SIGNUP: flag(),
  MULTI_ORG: flag(),
  ADMIN_IMPERSONATION: flag(),
  IMPERSONATION_SESSION_SECONDS: boundedInteger({
    min: MIN_IMPERSONATION_SESSION_SECONDS,
    max: MAX_IMPERSONATION_SESSION_SECONDS,
    fallback: DEFAULT_IMPERSONATION_SESSION_SECONDS,
  }),
  IMPERSONATION_NOTIFY: flagDefaultingTo(false),
  ADMIN_EMAIL: optionalString(),
  ADMIN_PASSWORD: optionalString(),
  LOG_LEVEL: logLevelField(),
  LOG_FORMAT: logFormatField(),
  OTEL_EXPORTER_OTLP_ENDPOINT: blankAsUndefined(httpUrl().optional()),
  REDIS_URL: optionalRedisUrl(),
  CALL_LOG_RETENTION_DAYS: boundedInteger({
    min: 1,
    max: MAX_CALL_LOG_RETENTION_DAYS,
    fallback: DEFAULT_CALL_LOG_RETENTION_DAYS,
  }),
});

// WHY: without `when`, zod skips the rule if any required variable is unset and the example
// secret stays unreported until the next run. The fields may then be unparsed or absent.
const coreEnvObject = coreEnvFields
  .refine(
    (value) =>
      !refusesExampleValues(withResolvedTargetEnv(value).TARGET_ENV) ||
      value.BETTER_AUTH_SECRET !== EXAMPLE_BETTER_AUTH_SECRET,
    {
      path: ["BETTER_AUTH_SECRET"],
      message: EXAMPLE_VALUE_REFUSED_MESSAGE,
      when: ({ value }) => value instanceof Object,
    },
  )
  .transform(withResolvedTargetEnv);

export const authEnvSchema = coreEnvFields
  .pick({
    NODE_ENV: true,
    TARGET_ENV: true,
    MAIL_PROVIDER: true,
    SMTP_URL: true,
    SMTP_HOST: true,
    SMTP_PORT: true,
    SMTP_USER: true,
    SMTP_PASS: true,
    SMTP_SECURE: true,
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: true,
  })
  .transform(withResolvedTargetEnv);

export type AuthEnv = z.infer<typeof authEnvSchema>;

export const coreEnvSchema = z.intersection(coreEnvObject, rawMailRules);

export const CORE_ENV_NAMES: readonly string[] = [
  "NODE_ENV",
  "TARGET_ENV",
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "APP_URL",
  "MAIL_PROVIDER",
  "SMTP_URL",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_SECURE",
  "EMAIL_FROM",
  "MAIL_MAX_MESSAGE_BYTES",
  "AUTH_PUBLIC_SIGNUP",
  "MULTI_ORG",
  "ADMIN_IMPERSONATION",
  "IMPERSONATION_SESSION_SECONDS",
  "IMPERSONATION_NOTIFY",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD",
  "LOG_LEVEL",
  "LOG_FORMAT",
  "OTEL_EXPORTER_OTLP_ENDPOINT",
  "REDIS_URL",
  "CALL_LOG_RETENTION_DAYS",
];

export type CoreEnv = z.infer<typeof coreEnvSchema>;
