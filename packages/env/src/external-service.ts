import { z } from "zod";
import { httpUrl } from "./fragments";
import { allOrNone, isSet, type EnvRule } from "./rules";
import {
  EXAMPLE_VALUE_REFUSED_MESSAGE,
  refusesExampleValues,
  targetEnvOrUndefined,
} from "./target-env";

export const EXAMPLE_SERVICE_SECRET =
  "whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtY2hhbmdlbWU=";

const PUBLISHED_SECRETS = [
  EXAMPLE_SERVICE_SECRET,
  "whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtcHJldmlvdXM=",
];

export interface ExternalServiceEnv {
  url: string;
  secret: string;
  previousSecret?: string;
}

interface ServiceVariableNames {
  url: string;
  secret: string;
  previousSecret: string;
}

const UPPER_SNAKE_CASE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

// WHY: 32 bytes are 43 base64 characters and one "="; the last character carries two unused bits,
// which must be zero, so only these 16 characters are canonical there.
const SECRET_OF_32_BYTES = /^whsec_[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

const SECRET_FORMAT_MESSAGE = "must be whsec_ followed by base64 of 32 bytes";
const URL_PARTS_MESSAGE = "must not contain user info, a query or a fragment";

function serviceVariableNames(name: string): ServiceVariableNames {
  if (!UPPER_SNAKE_CASE.test(name)) {
    throw new Error(`external service name must be upper snake case: ${name}`);
  }
  return {
    url: `${name}_SERVICE_URL`,
    secret: `${name}_SERVICE_SECRET`,
    previousSecret: `${name}_SERVICE_PREVIOUS_SECRET`,
  };
}

function urlProblem(value: string): string | undefined {
  const parsed = httpUrl().safeParse(value);
  if (!parsed.success) {
    return parsed.error.issues[0].message;
  }
  const { username, password } = new URL(parsed.data);
  const hasForbiddenPart =
    username !== "" || password !== "" || /[?#]/.test(parsed.data);
  return hasForbiddenPart ? URL_PARTS_MESSAGE : undefined;
}

function secretProblem(
  value: string,
  env: Record<string, unknown>,
): string | undefined {
  if (!SECRET_OF_32_BYTES.test(value)) {
    return SECRET_FORMAT_MESSAGE;
  }
  if (
    PUBLISHED_SECRETS.includes(value) &&
    refusesExampleValues(targetEnvOrUndefined(env))
  ) {
    return EXAMPLE_VALUE_REFUSED_MESSAGE;
  }
  return undefined;
}

function validValue(
  variable: string,
  problemOf: (
    value: string,
    env: Record<string, unknown>,
  ) => string | undefined,
): EnvRule {
  return (env, ctx) => {
    const value = env[variable];
    const message = isSet(value) ? problemOf(value, env) : undefined;
    if (message !== undefined) {
      ctx.addIssue({ code: "custom", path: [variable], message });
    }
  };
}

function previousSecretNeedsSecret(names: ServiceVariableNames): EnvRule {
  return (env, ctx) => {
    // WHY: with a URL set, allOrNone already reports the missing secret.
    if (
      isSet(env[names.previousSecret]) &&
      !isSet(env[names.secret]) &&
      !isSet(env[names.url])
    ) {
      ctx.addIssue({
        code: "custom",
        path: [names.previousSecret],
        message: `needs ${names.secret}`,
        params: { missing: [names.secret] },
      });
    }
  };
}

function serviceRules(name: string): EnvRule[] {
  const names = serviceVariableNames(name);
  return [
    allOrNone([names.url, names.secret], `${name} service`),
    previousSecretNeedsSecret(names),
    validValue(names.url, urlProblem),
    validValue(names.secret, secretProblem),
    validValue(
      names.previousSecret,
      (value, env) =>
        secretProblem(value, env) ??
        (value === env[names.secret]
          ? `must differ from ${names.secret}`
          : undefined),
    ),
  ];
}

export function externalServiceEnvSchema(
  name: string,
): z.ZodType<Record<string, string | undefined>> {
  const rules = serviceRules(name);
  return z
    .custom<Record<string, string | undefined>>()
    .superRefine((source, ctx) => {
      for (const rule of rules) {
        rule(source, ctx);
      }
    })
    .overwrite(() => ({}));
}

export function readExternalServiceEnv(
  name: string,
  source: Record<string, string | undefined>,
): ExternalServiceEnv | null {
  const names = serviceVariableNames(name);
  const url = source[names.url];
  const secret = source[names.secret];
  const previousSecret = source[names.previousSecret];
  if (!isSet(url) || !isSet(secret)) {
    return null;
  }
  return {
    url: url.trim(),
    secret,
    ...(isSet(previousSecret) ? { previousSecret } : {}),
  };
}
