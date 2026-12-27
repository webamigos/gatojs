import { allOrNone, blankAsUndefined, redisUrl } from "@gatojs/env";
import { z } from "zod";
import { project } from "@/shared/config/project";

export interface JobsEnv {
  REDIS_URL: string;
  REDIS_PASSWORD: string | undefined;
  JOBS_CONCURRENCY: number;
  JOBS_PREFIX: string;
  JOBS_SHUTDOWN_TIMEOUT_MS: number;
  JOBS_WORKER_PORT: number;
  JOBS_DB_POOL_MAX: number;
  JOBS_DASHBOARD_USER: string | undefined;
  JOBS_DASHBOARD_PASSWORD: string | undefined;
  JOBS_DASHBOARD_READ_ONLY: boolean;
  JOBS_MAX_ENVELOPE_BYTES: number;
}

export const DEFAULT_JOBS_CONCURRENCY = 5;

const REDIS_URL_REQUIRED =
  "REDIS_URL is required when the jobs module is enabled";
const REDIS_URL_SCHEME = "must be a redis:// or rediss:// URL";
const DOUBLE_PASSWORD = "must not be set when REDIS_URL has a password";
const POSITIVE_INTEGER = "must be a positive integer";
const PORT_NUMBER = "must be a port number from 1 to 65535";
const PREFIX_PATTERN = /^[a-z0-9_-]+$/;
const DASHBOARD_PASSWORD_MIN_LENGTH = 16;
const MAX_PORT = 65535;
const DEFAULT_MAX_ENVELOPE_BYTES = 65536;

const optionalText = blankAsUndefined(z.string().optional());

function positiveInteger(fallback: number) {
  return blankAsUndefined(
    z
      .string()
      .trim()
      .regex(/^0*[1-9]\d*$/, POSITIVE_INTEGER)
      .transform(Number)
      .optional(),
  ).transform((value) => value ?? fallback);
}

function portNumber(fallback: number) {
  return blankAsUndefined(
    z
      .string()
      .trim()
      .regex(/^\d+$/, PORT_NUMBER)
      .transform(Number)
      .refine((port) => port >= 1 && port <= MAX_PORT, PORT_NUMBER)
      .optional(),
  ).transform((value) => value ?? fallback);
}

const redisUrlField = blankAsUndefined(
  z
    .string({ error: REDIS_URL_REQUIRED })
    .refine((value) => redisUrl().safeParse(value).success, REDIS_URL_SCHEME),
);

const prefixField = blankAsUndefined(
  z
    .string()
    .regex(PREFIX_PATTERN, `must match ${PREFIX_PATTERN.source}`)
    .optional(),
).transform((value) => value ?? project.slug);

const dashboardPasswordField = blankAsUndefined(
  z
    .string()
    .min(
      DASHBOARD_PASSWORD_MIN_LENGTH,
      `must be at least ${DASHBOARD_PASSWORD_MIN_LENGTH} characters`,
    )
    .optional(),
);

const readOnlyField = blankAsUndefined(
  z.enum(["true", "false"]).optional(),
).transform((value) => value !== "false");

function urlHasPassword(url: string): boolean {
  return URL.canParse(url) && new URL(url).password !== "";
}

const fields = z.object({
  REDIS_URL: redisUrlField,
  REDIS_PASSWORD: optionalText,
  JOBS_CONCURRENCY: positiveInteger(DEFAULT_JOBS_CONCURRENCY),
  JOBS_PREFIX: prefixField,
  JOBS_SHUTDOWN_TIMEOUT_MS: positiveInteger(25000),
  JOBS_WORKER_PORT: portNumber(3100),
  JOBS_DB_POOL_MAX: positiveInteger(20),
  JOBS_DASHBOARD_USER: optionalText,
  JOBS_DASHBOARD_PASSWORD: dashboardPasswordField,
  JOBS_DASHBOARD_READ_ONLY: readOnlyField,
  JOBS_MAX_ENVELOPE_BYTES: positiveInteger(DEFAULT_MAX_ENVELOPE_BYTES),
});

type ParsedFields = z.output<typeof fields>;

function toJobsEnv(value: ParsedFields): JobsEnv {
  return {
    REDIS_URL: value.REDIS_URL,
    REDIS_PASSWORD: value.REDIS_PASSWORD,
    JOBS_CONCURRENCY: value.JOBS_CONCURRENCY,
    JOBS_PREFIX: value.JOBS_PREFIX,
    JOBS_SHUTDOWN_TIMEOUT_MS: value.JOBS_SHUTDOWN_TIMEOUT_MS,
    JOBS_WORKER_PORT: value.JOBS_WORKER_PORT,
    JOBS_DB_POOL_MAX: value.JOBS_DB_POOL_MAX,
    JOBS_DASHBOARD_USER: value.JOBS_DASHBOARD_USER,
    JOBS_DASHBOARD_PASSWORD: value.JOBS_DASHBOARD_PASSWORD,
    JOBS_DASHBOARD_READ_ONLY: value.JOBS_DASHBOARD_READ_ONLY,
    JOBS_MAX_ENVELOPE_BYTES: value.JOBS_MAX_ENVELOPE_BYTES,
  };
}

export const envSchema: z.ZodType<JobsEnv> = fields
  .superRefine(
    allOrNone(
      ["JOBS_DASHBOARD_USER", "JOBS_DASHBOARD_PASSWORD"],
      "the worker dashboard",
    ),
  )
  .superRefine((value, context) => {
    if (value.REDIS_PASSWORD !== undefined && urlHasPassword(value.REDIS_URL)) {
      context.addIssue({
        code: "custom",
        path: ["REDIS_PASSWORD"],
        message: DOUBLE_PASSWORD,
      });
    }
  })
  .transform(toJobsEnv);

export function readJobsEnv(
  source: Record<string, string | undefined> = process.env,
): JobsEnv {
  return envSchema.parse(source);
}

const maxEnvelopeBytesField = positiveInteger(DEFAULT_MAX_ENVELOPE_BYTES);

export function readMaxEnvelopeBytes(
  source: Record<string, string | undefined> = process.env,
): number {
  return maxEnvelopeBytesField.parse(source.JOBS_MAX_ENVELOPE_BYTES);
}
