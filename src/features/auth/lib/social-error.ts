interface ProviderOption {
  id: string;
  label: string;
}

export interface SocialErrorMessage {
  key: string;
  values?: { provider: string };
}

const GENERIC_KEY = "auth.error-social-generic";

const PLAIN_KEYS: Readonly<Record<string, string>> = {
  signup_disabled: "auth.error-social-sign-up-first",
  SIGNUP_DISABLED: "core.auth-errors.signup-disabled",
  SIGNUP_HANDLER_FAILED: "core.auth-errors.signup-handler-failed",
  email_not_verified: "auth.error-email-not-verified",
  EMAIL_NOT_VERIFIED: "auth.error-email-not-verified",
};

const PROVIDER_KEYS: Readonly<Record<string, string>> = {
  account_not_linked: "auth.error-account-not-linked",
  email_not_found: "auth.error-provider-no-email",
  SOCIAL_SIGN_IN_NOT_ALLOWED: "auth.error-social-not-allowed",
  IMPERSONATION_BLOCKED: "auth.error-social-impersonating",
};

const CANCELLED_CONSENT = "access_denied";

function ownValue(
  map: Readonly<Record<string, string>>,
  code: string,
): string | undefined {
  return Object.hasOwn(map, code) ? map[code] : undefined;
}

export function socialErrorMessage(input: {
  error: unknown;
  provider: unknown;
  providers: readonly ProviderOption[];
}): SocialErrorMessage | null {
  const { error } = input;
  if (error === undefined || error === null || error === CANCELLED_CONSENT) {
    return null;
  }
  if (typeof error !== "string") {
    return { key: GENERIC_KEY };
  }
  const plainKey = ownValue(PLAIN_KEYS, error);
  if (plainKey !== undefined) {
    return { key: plainKey };
  }
  const providerKey = ownValue(PROVIDER_KEYS, error);
  const configured = input.providers.find(({ id }) => id === input.provider);
  if (providerKey === undefined || configured === undefined) {
    return { key: GENERIC_KEY };
  }
  return { key: providerKey, values: { provider: configured.label } };
}
