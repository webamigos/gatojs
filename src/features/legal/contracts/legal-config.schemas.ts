import * as z from "zod/mini";

export const COOKIE_CATEGORIES = [
  "preferences",
  "analytics",
  "marketing",
] as const;

export type CookieCategory = (typeof COOKIE_CATEGORIES)[number];

export const DEFAULT_CONSENT_COOKIE_NAME = "cookie_consent";

export const DEFAULT_CONSENT_MAX_AGE_DAYS = 180;

export function isCookieCategory(value: unknown): value is CookieCategory {
  return (COOKIE_CATEGORIES as readonly unknown[]).includes(value);
}

function receivedType(input: unknown): string {
  return typeof input === "number" && !Number.isFinite(input)
    ? String(input)
    : z.util.parsedType(input);
}

function wrongTypeMessage(expected: "array" | "object") {
  return ({ input }: { readonly input?: unknown }): string =>
    `Invalid input: expected ${expected}, received ${receivedType(input)}`;
}

const cookieCategoriesSchema = z.pipe(
  z.array(z.unknown(), { error: wrongTypeMessage("array") }).check(
    z.superRefine((categories, context) => {
      const seen = new Set<unknown>();
      categories.forEach((category, index) => {
        if (!isCookieCategory(category)) {
          context.addIssue({
            code: "custom",
            path: [index],
            message: `unknown cookie category: ${String(category)}`,
          });
        } else if (seen.has(category)) {
          context.addIssue({
            code: "custom",
            path: [index],
            message: `duplicate cookie category: ${category}`,
          });
        }
        seen.add(category);
      });
    }),
  ),
  z.transform((categories) => categories as CookieCategory[]),
);

const CONSENT_VERSION_MESSAGE = "consentVersion must be a positive integer";

const consentVersionSchema = z
  .int({ error: CONSENT_VERSION_MESSAGE })
  .check(z.minimum(1, { error: CONSENT_VERSION_MESSAGE }));

export const DEFAULT_TERMS_VERSION = 1;

const TERMS_VERSION_MESSAGE = "termsVersion must be a positive integer";

const termsVersionSchema = z
  .int({ error: TERMS_VERSION_MESSAGE })
  .check(z.minimum(1, { error: TERMS_VERSION_MESSAGE }));

const CONSENT_COOKIE_NAME_MESSAGE =
  "consentCookieName must be 1-64 letters, digits, _ or -";

const RESERVED_CONSENT_COOKIE_NAME_MESSAGE =
  "consentCookieName must not be NEXT_LOCALE, a better-auth cookie or use the __Host- or __Secure- prefix";

const RESERVED_COOKIE_NAME_PATTERN =
  /^(next_locale$|better-auth|__host-|__secure-)/i;

const consentCookieNameSchema = z
  .string({ error: CONSENT_COOKIE_NAME_MESSAGE })
  .check(
    z.regex(/^[A-Za-z0-9_-]{1,64}$/, { error: CONSENT_COOKIE_NAME_MESSAGE }),
    z.refine((name) => !RESERVED_COOKIE_NAME_PATTERN.test(name), {
      error: RESERVED_CONSENT_COOKIE_NAME_MESSAGE,
    }),
  );

const CONSENT_MAX_AGE_DAYS_MESSAGE =
  "consentMaxAgeDays must be an integer from 1 to 395";

const consentMaxAgeDaysSchema = z
  .int({ error: CONSENT_MAX_AGE_DAYS_MESSAGE })
  .check(
    z.minimum(1, { error: CONSENT_MAX_AGE_DAYS_MESSAGE }),
    z.maximum(395, { error: CONSENT_MAX_AGE_DAYS_MESSAGE }),
  );

export const legalConfigSchema = z.object(
  {
    cookieCategories: cookieCategoriesSchema,
    consentVersion: consentVersionSchema,
    termsVersion: z._default(termsVersionSchema, DEFAULT_TERMS_VERSION),
    consentCookieName: z._default(
      consentCookieNameSchema,
      DEFAULT_CONSENT_COOKIE_NAME,
    ),
    consentMaxAgeDays: z._default(
      consentMaxAgeDaysSchema,
      DEFAULT_CONSENT_MAX_AGE_DAYS,
    ),
    signupTermsAcceptance: z.optional(
      z.boolean({ error: "signupTermsAcceptance must be true or false" }),
    ),
  },
  { error: wrongTypeMessage("object") },
);

export type LegalConfigInput = z.input<typeof legalConfigSchema>;
