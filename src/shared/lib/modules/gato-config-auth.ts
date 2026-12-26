import {
  SOCIAL_PROVIDER_IDS,
  socialProviderEnvNames,
} from "@gatojs/env/social-providers";
import { isSensitiveKey } from "@/shared/lib/redaction/sensitive-keys";
import type { GatoConfig } from "./gato-config";

export { SOCIAL_PROVIDER_IDS, socialProviderEnvNames };

export type SocialProviderId = (typeof SOCIAL_PROVIDER_IDS)[number];

export const TESTED_SOCIAL_PROVIDERS: Readonly<
  Record<"google" | "github" | "microsoft", { label: string }>
> = {
  google: { label: "Google" },
  github: { label: "GitHub" },
  microsoft: { label: "Microsoft" },
};

export type SocialPrompt = "select_account" | "consent" | "login";

export interface GatoSocialProviderBase {
  label?: string;
  scopes?: readonly string[];
  disableSignUp?: boolean;
}

export type GatoSocialProvider = (
  | { id: "google"; hostedDomain?: string; prompt?: SocialPrompt }
  | { id: "microsoft"; tenantId?: string; prompt?: SocialPrompt }
  | { id: Exclude<SocialProviderId, "google" | "microsoft"> }
) &
  GatoSocialProviderBase;

export interface GatoAuth {
  password?: { minLength?: number; enabled?: boolean };
  magicLink?: boolean | { expiresInMinutes?: number };
  twoFactor?: boolean;
  session?: { expiresInDays?: number; refreshAfterHours?: number };
  emailVerification?: "off" | "required";
  socialProviders?: readonly GatoSocialProvider[];
  socialSignInForSuperadmin?: boolean;
  organizationMemberLimit?: number;
}

export interface AuthSettings {
  passwordEnabled: boolean;
  passwordMinLength: number;
  sessionExpiresInSeconds: number;
  sessionUpdateAgeSeconds: number;
  emailVerification: "off" | "required";
  socialProviders: readonly GatoSocialProvider[];
  socialSignInForSuperadmin: boolean;
  organizationMemberLimit: number;
  magicLink: { expiresInMinutes: number } | null;
  twoFactorEnabled: boolean;
}

export const DEFAULT_MAGIC_LINK_MINUTES = 15;
export const MIN_MAGIC_LINK_MINUTES = 5;
export const MAX_MAGIC_LINK_MINUTES = 60;
const DEFAULT_PASSWORD_MIN_LENGTH = 8;
const MAX_PASSWORD_MIN_LENGTH = 128;
const DEFAULT_SESSION_DAYS = 7;
const MAX_SESSION_DAYS = 90;
const DEFAULT_REFRESH_HOURS = 24;
const HOURS_PER_DAY = 24;
const SECONDS_PER_DAY = 86400;
const SECONDS_PER_HOUR = 3600;
const DEFAULT_ORGANIZATION_MEMBER_LIMIT = 10_000;
const MAX_ORGANIZATION_MEMBER_LIMIT = 1_000_000;
const LABEL_MAX_LENGTH = 40;
const MAX_SUGGESTION_DISTANCE = 2;
const PROMPTS: readonly string[] = ["select_account", "consent", "login"];
const MICROSOFT_TENANT_ALIASES: readonly string[] = [
  "common",
  "organizations",
  "consumers",
];
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveMagicLink(
  value: GatoAuth["magicLink"],
): AuthSettings["magicLink"] {
  if (value === undefined || value === false) {
    return null;
  }
  const minutes = value === true ? undefined : value.expiresInMinutes;
  return { expiresInMinutes: minutes ?? DEFAULT_MAGIC_LINK_MINUTES };
}

export function resolveAuthSettings(config: GatoConfig): AuthSettings {
  const auth = config.auth;
  return {
    passwordEnabled: auth?.password?.enabled ?? true,
    passwordMinLength: auth?.password?.minLength ?? DEFAULT_PASSWORD_MIN_LENGTH,
    sessionExpiresInSeconds:
      (auth?.session?.expiresInDays ?? DEFAULT_SESSION_DAYS) * SECONDS_PER_DAY,
    sessionUpdateAgeSeconds:
      (auth?.session?.refreshAfterHours ?? DEFAULT_REFRESH_HOURS) *
      SECONDS_PER_HOUR,
    emailVerification: auth?.emailVerification ?? "off",
    socialProviders: auth?.socialProviders ?? [],
    socialSignInForSuperadmin: auth?.socialSignInForSuperadmin ?? false,
    organizationMemberLimit:
      auth?.organizationMemberLimit ?? DEFAULT_ORGANIZATION_MEMBER_LIMIT,
    magicLink: resolveMagicLink(auth?.magicLink),
    twoFactorEnabled: auth?.twoFactor ?? false,
  };
}

function isIntegerInRange(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function rangeProblem(
  path: string,
  value: unknown,
  min: number,
  max: number,
): string[] {
  if (isIntegerInRange(value, min, max)) {
    return [];
  }
  return [`${path}: must be an integer from ${min} to ${max}: ${value}`];
}

function passwordProblems(auth: GatoAuth): string[] {
  const minLength = auth.password?.minLength;
  if (minLength === undefined) {
    return [];
  }
  return rangeProblem(
    "auth.password.minLength",
    minLength,
    DEFAULT_PASSWORD_MIN_LENGTH,
    MAX_PASSWORD_MIN_LENGTH,
  );
}

function sessionProblems(auth: GatoAuth): string[] {
  const session = auth.session;
  if (session === undefined) {
    return [];
  }
  const days = session.expiresInDays;
  const daysProblems =
    days === undefined
      ? []
      : rangeProblem("auth.session.expiresInDays", days, 1, MAX_SESSION_DAYS);
  const refresh = session.refreshAfterHours;
  if (refresh === undefined) {
    return daysProblems;
  }
  const effectiveDays =
    days !== undefined && isIntegerInRange(days, 1, MAX_SESSION_DAYS)
      ? days
      : DEFAULT_SESSION_DAYS;
  return [
    ...daysProblems,
    ...rangeProblem(
      "auth.session.refreshAfterHours",
      refresh,
      1,
      effectiveDays * HOURS_PER_DAY,
    ),
  ];
}

function emailVerificationProblems(auth: GatoAuth): string[] {
  const value = auth.emailVerification;
  if (value === undefined || value === "off" || value === "required") {
    return [];
  }
  return [`auth.emailVerification: must be "off" or "required": ${value}`];
}

function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const substitution = left[row - 1] === right[column - 1] ? 0 : 1;
      current.push(
        Math.min(
          previous[column] + 1,
          current[column - 1] + 1,
          previous[column - 1] + substitution,
        ),
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function closestProviderId(id: string): string | undefined {
  const ranked = SOCIAL_PROVIDER_IDS.map((candidate) => ({
    candidate,
    distance: editDistance(id, candidate),
  })).sort((a, b) => a.distance - b.distance);
  const best = ranked[0];
  return best.distance <= MAX_SUGGESTION_DISTANCE ? best.candidate : undefined;
}

function isKnownProviderId(id: unknown): id is SocialProviderId {
  return (SOCIAL_PROVIDER_IDS as readonly unknown[]).includes(id);
}

function unknownIdProblem(path: string, id: unknown): string {
  const suggestion = typeof id === "string" ? closestProviderId(id) : undefined;
  const hint =
    suggestion === undefined ? "" : ` (did you mean "${suggestion}"?)`;
  return `${path}.id: unknown provider: ${id}${hint}`;
}

function labelProblems(path: string, id: string, label: unknown): string[] {
  if (label === undefined) {
    return Object.hasOwn(TESTED_SOCIAL_PROVIDERS, id)
      ? []
      : [`${path}.label: required for ${id}`];
  }
  if (
    typeof label !== "string" ||
    label.length < 1 ||
    label.length > LABEL_MAX_LENGTH
  ) {
    return [`${path}.label: must be 1 to ${LABEL_MAX_LENGTH} characters`];
  }
  return [];
}

function foreignOptionProblems(
  path: string,
  id: string,
  provider: Record<string, unknown>,
): string[] {
  const owners: Record<string, readonly string[]> = {
    hostedDomain: ["google"],
    tenantId: ["microsoft"],
    prompt: ["google", "microsoft"],
  };
  return Object.entries(owners)
    .filter(
      ([option, ids]) => Object.hasOwn(provider, option) && !ids.includes(id),
    )
    .map(([option]) => `${path}.${option}: not an option for ${id}`);
}

function secretProblems(
  path: string,
  id: string,
  provider: Record<string, unknown>,
): string[] {
  const envName = socialProviderEnvNames(id).clientSecret;
  return Object.keys(provider)
    .filter((key) => isSensitiveKey(key))
    .map((key) => `${path}.${key}: secrets go in env: ${envName}`);
}

function tenantProblems(path: string, provider: Record<string, unknown>) {
  const tenantId = provider.tenantId;
  if (
    provider.id !== "microsoft" ||
    tenantId === undefined ||
    (typeof tenantId === "string" &&
      (MICROSOFT_TENANT_ALIASES.includes(tenantId) || GUID.test(tenantId)))
  ) {
    return [];
  }
  return [
    `${path}.tenantId: must be "common", "organizations", "consumers" or a tenant GUID: ${tenantId}`,
  ];
}

function promptProblems(path: string, provider: Record<string, unknown>) {
  const prompt = provider.prompt;
  if (
    prompt === undefined ||
    (provider.id !== "google" && provider.id !== "microsoft") ||
    (typeof prompt === "string" && PROMPTS.includes(prompt))
  ) {
    return [];
  }
  return [
    `${path}.prompt: must be "select_account", "consent" or "login": ${prompt}`,
  ];
}

function scopeProblems(path: string, scopes: unknown): string[] {
  if (!Array.isArray(scopes)) {
    return [];
  }
  return scopes.flatMap((scope: unknown, index) =>
    typeof scope === "string" && scope !== "" && !/\s/.test(scope)
      ? []
      : [`${path}.scopes[${index}]: must be a non-empty string without spaces`],
  );
}

function providerProblems(
  provider: GatoSocialProvider,
  index: number,
  firstIndexOf: Map<unknown, number>,
): string[] {
  const path = `auth.socialProviders[${index}]`;
  const record = provider as unknown as Record<string, unknown>;
  const id = record.id;
  if (!isKnownProviderId(id)) {
    return [unknownIdProblem(path, id)];
  }
  const first = firstIndexOf.get(id);
  firstIndexOf.set(id, first ?? index);
  const duplicate =
    first === undefined
      ? []
      : [`${path}.id: duplicates auth.socialProviders[${first}]: ${id}`];
  return [
    ...duplicate,
    ...labelProblems(path, id, record.label),
    ...foreignOptionProblems(path, id, record),
    ...secretProblems(path, id, record),
    ...tenantProblems(path, record),
    ...promptProblems(path, record),
    ...scopeProblems(path, record.scopes),
  ];
}

function socialProvidersProblems(auth: GatoAuth): string[] {
  const firstIndexOf = new Map<unknown, number>();
  return (auth.socialProviders ?? []).flatMap((provider, index) =>
    providerProblems(provider, index, firstIndexOf),
  );
}

function superadminSwitchProblems(auth: GatoAuth): string[] {
  const value = auth.socialSignInForSuperadmin;
  return value === undefined || typeof value === "boolean"
    ? []
    : ["auth.socialSignInForSuperadmin: must be true or false"];
}

function organizationMemberLimitProblems(auth: GatoAuth): string[] {
  const limit = auth.organizationMemberLimit;
  if (limit === undefined) {
    return [];
  }
  return rangeProblem(
    "auth.organizationMemberLimit",
    limit,
    1,
    MAX_ORGANIZATION_MEMBER_LIMIT,
  );
}

function magicLinkProblems(auth: GatoAuth): string[] {
  const value: unknown = auth.magicLink;
  if (value === undefined || typeof value === "boolean") {
    return [];
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return ["auth.magicLink: must be true, false or an object"];
  }
  const minutes = (value as { expiresInMinutes?: unknown }).expiresInMinutes;
  if (minutes === undefined) {
    return [];
  }
  return rangeProblem(
    "auth.magicLink.expiresInMinutes",
    minutes,
    MIN_MAGIC_LINK_MINUTES,
    MAX_MAGIC_LINK_MINUTES,
  );
}

function passwordSwitchProblems(auth: GatoAuth): string[] {
  const enabled: unknown = auth.password?.enabled;
  if (enabled === undefined || enabled === true) {
    return [];
  }
  if (enabled === false) {
    return resolveMagicLink(auth.magicLink) === null
      ? ["auth.password.enabled: false needs auth.magicLink"]
      : [];
  }
  return ["auth.password.enabled: must be true or false"];
}

function twoFactorProblems(auth: GatoAuth): string[] {
  const value: unknown = auth.twoFactor;
  if (value === undefined || value === false) {
    return [];
  }
  if (value !== true) {
    return ["auth.twoFactor: must be true or false"];
  }
  return auth.password?.enabled === false
    ? [
        "auth.twoFactor: needs password sign-in; remove auth.password.enabled: false or auth.twoFactor",
      ]
    : [];
}

export function authProblems(config: GatoConfig): string[] {
  const auth = config.auth;
  if (auth === undefined) {
    return [];
  }
  return [
    ...passwordProblems(auth),
    ...sessionProblems(auth),
    ...emailVerificationProblems(auth),
    ...socialProvidersProblems(auth),
    ...superadminSwitchProblems(auth),
    ...organizationMemberLimitProblems(auth),
    ...magicLinkProblems(auth),
    ...passwordSwitchProblems(auth),
    ...twoFactorProblems(auth),
  ];
}
