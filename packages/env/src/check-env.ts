import { z } from "zod";
import { coreEnvSchema, type CoreEnv } from "./core-env-schema";
import { loggingWarnings } from "./logging";
import {
  envWarnings,
  mailTransportRules,
  productionMailRule,
  type MailEnvOptions,
} from "./mail";
import {
  socialProviderEnvRules,
  socialProviderEnvWarnings,
} from "./social-providers";

export type EnvSource = Record<string, string | undefined>;

export interface EnvIssue {
  name: string;
  message: string;
}

export type EnvCheck =
  { ok: true; env: CoreEnv } | { ok: false; issues: EnvIssue[] };

export type EnvParse =
  | { success: true; data: CoreEnv }
  | { success: false; issues: z.core.$ZodIssue[] };

export interface EnvCheckOptions extends MailEnvOptions {
  socialProviderIds?: readonly string[];
}

export interface StartupIo {
  error: (message: string) => void;
  warn: (message: string) => void;
  exit: (code: number) => void;
}

const NEXT_PRODUCTION_BUILD_PHASE = "phase-production-build";

function rawTransportRules(options: EnvCheckOptions): z.ZodType {
  const rules = [
    productionMailRule(options),
    mailTransportRules(options),
    ...socialProviderEnvRules(options.socialProviderIds ?? []),
  ];
  return z
    .unknown()
    .superRefine((source, ctx) => {
      for (const rule of rules) {
        rule(source as Record<string, unknown>, ctx);
      }
    })
    .overwrite(() => ({}));
}

export function fullSchema(
  moduleSchemas: readonly z.ZodType[],
  options: EnvCheckOptions,
): z.ZodType<CoreEnv> {
  return moduleSchemas.reduce<z.ZodType<CoreEnv>>(
    (schema, moduleSchema) =>
      z.intersection(schema, moduleSchema) as unknown as z.ZodType<CoreEnv>,
    z.intersection(
      coreEnvSchema,
      rawTransportRules(options),
    ) as unknown as z.ZodType<CoreEnv>,
  );
}

// WHY: next to an open schema a strict module schema does not refuse the variables of the others.
const acceptsEveryName = z.unknown().overwrite(() => ({}));

export function safeParseEnv(
  source: EnvSource,
  moduleSchemas: readonly z.ZodType[],
  options: EnvCheckOptions,
): EnvParse {
  const issues = [
    coreEnvSchema,
    rawTransportRules(options),
    ...moduleSchemas,
  ].flatMap(
    (schema) =>
      z.intersection(acceptsEveryName, schema).safeParse(source).error
        ?.issues ?? [],
  );
  if (issues.length > 0) {
    return { success: false, issues };
  }
  return {
    success: true,
    data: fullSchema(moduleSchemas, options).parse(source),
  };
}

export function uniqueIssues(issues: readonly z.core.$ZodIssue[]): EnvIssue[] {
  const seen = new Set<string>();
  const unique: EnvIssue[] = [];
  for (const issue of issues) {
    const name = issue.path.join(".") || "(env)";
    const key = `${name}\u0000${issue.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push({ name, message: issue.message });
    }
  }
  return unique;
}

export function checkEnv(
  source: EnvSource,
  moduleSchemas: readonly z.ZodType[],
  options: EnvCheckOptions = {},
): EnvCheck {
  const result = safeParseEnv(source, moduleSchemas, options);
  if (result.success) {
    return { ok: true, env: result.data };
  }
  return { ok: false, issues: uniqueIssues(result.issues) };
}

export function formatEnvReport(issues: readonly EnvIssue[]): string {
  return [
    `Invalid environment variables (${issues.length}):`,
    ...issues.map(({ name, message }) => `- ${name}: ${message}`),
  ].join("\n");
}

export function parseEnv(
  source: EnvSource,
  moduleSchemas: readonly z.ZodType[],
  options?: EnvCheckOptions,
): CoreEnv {
  const result = checkEnv(source, moduleSchemas, options);
  if (!result.ok) {
    const details = result.issues
      .map(({ name, message }) => `${name}: ${message}`)
      .join("; ");
    throw new Error(`Invalid environment variables: ${details}`);
  }
  return result.env;
}

export function verifyEnvOnStartup(
  source: EnvSource,
  io: StartupIo,
  moduleSchemas: readonly z.ZodType[],
  options?: EnvCheckOptions,
): void {
  if (source.NEXT_PHASE === NEXT_PRODUCTION_BUILD_PHASE) {
    return;
  }
  const result = checkEnv(source, moduleSchemas, options);
  if (!result.ok) {
    io.error(formatEnvReport(result.issues));
    io.exit(1);
    return;
  }
  for (const warning of [
    ...envWarnings(result.env, options),
    ...loggingWarnings(result.env),
    ...socialProviderEnvWarnings(
      { ...source, TARGET_ENV: result.env.TARGET_ENV },
      options?.socialProviderIds ?? [],
    ),
  ]) {
    io.warn(warning);
  }
}

// WHY: keeps process.exit out of instrumentation.ts, which Turbopack also compiles for Edge and warns about.
export const processStartupIo: StartupIo = {
  // eslint-disable-next-line no-console -- the startup report goes to stderr before the logger exists
  error: (message: string) => console.error(message),
  // eslint-disable-next-line no-console -- startup warnings go to stderr before the logger exists
  warn: (message: string) => console.warn(message),
  exit: (code: number) => process.exit(code),
};
