import type { z } from "zod";
import {
  COOKIE_CATEGORIES,
  DEFAULT_CONSENT_COOKIE_NAME,
  DEFAULT_CONSENT_MAX_AGE_DAYS,
  DEFAULT_TERMS_VERSION,
  isCookieCategory,
  legalConfigSchema,
  type CookieCategory,
} from "./contracts/legal-config.schemas";

export { COOKIE_CATEGORIES, isCookieCategory, type CookieCategory };

export interface LegalConfig {
  readonly cookieCategories: readonly CookieCategory[];
  readonly consentVersion: number;
  readonly termsVersion?: number;
  readonly consentCookieName?: string;
  readonly consentMaxAgeDays?: number;
  readonly signupTermsAcceptance?: boolean;
}

export interface ResolvedLegalConfig extends LegalConfig {
  readonly termsVersion: number;
}

export class LegalConfigError extends Error {
  name = "LegalConfigError";
}

export class LegalTermsOutdatedError extends Error {
  name = "LegalTermsOutdatedError";

  constructor(acceptedVersion: number, currentVersion: number) {
    super(
      `The accepted terms version ${acceptedVersion} is not the current version ${currentVersion}`,
    );
  }
}

export const LEGAL_CONFIG_FILE = "src/features/legal/legal.config.ts";

const FAIL_CLOSED_CONFIG: ResolvedLegalConfig = {
  cookieCategories: [],
  consentVersion: 1,
  termsVersion: DEFAULT_TERMS_VERSION,
  consentCookieName: DEFAULT_CONSENT_COOKIE_NAME,
  consentMaxAgeDays: DEFAULT_CONSENT_MAX_AGE_DAYS,
};

function describeProblems(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.length === 0 ? "(root)" : issue.path.join(".");
      return `${field}: ${issue.message}`;
    })
    .join("; ");
}

function withSignupDefaults(config: ResolvedLegalConfig): ResolvedLegalConfig {
  return {
    ...config,
    signupTermsAcceptance: config.signupTermsAcceptance ?? false,
  };
}

function asksForTerms(input: unknown): boolean {
  const wish = (input as { signupTermsAcceptance?: unknown } | null | undefined)
    ?.signupTermsAcceptance;
  return wish !== undefined && wish !== false;
}

export function defineLegalConfig(input: LegalConfig): ResolvedLegalConfig {
  const parsed = legalConfigSchema.safeParse(input);
  if (!parsed.success) {
    throw new LegalConfigError(
      `Invalid legal config: ${describeProblems(parsed.error)}`,
    );
  }
  return withSignupDefaults(parsed.data);
}

export function resolveLegalConfig(input: unknown): {
  config: ResolvedLegalConfig;
  error: LegalConfigError | null;
} {
  const parsed = legalConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      config: {
        ...FAIL_CLOSED_CONFIG,
        signupTermsAcceptance: asksForTerms(input),
      },
      error: new LegalConfigError(
        `Invalid ${LEGAL_CONFIG_FILE}: ${describeProblems(parsed.error)}`,
      ),
    };
  }
  return { config: withSignupDefaults(parsed.data), error: null };
}
