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
  SECOND_FACTOR_REQUIRED: "auth.error-second-factor",
};

const PROVIDER_KEYS: Readonly<Record<string, string>> = {
  account_not_linked: "auth.error-account-not-linked",
  email_not_found: "auth.error-provider-no-email",
  SOCIAL_SIGN_IN_NOT_ALLOWED: "auth.error-social-not-allowed",
  IMPERSONATION_BLOCKED: "auth.error-social-impersonating",
};

const PASSWORDS_OFF_KEYS: Readonly<Record<string, string>> = {
  "auth.error-account-not-linked":
    "auth.error-account-not-linked-passwords-off",
  "auth.error-social-not-allowed":
    "auth.error-social-not-allowed-passwords-off",
  "auth.error-social-generic": "auth.error-social-generic-passwords-off",
  "auth.error-social-sign-up-first":
    "auth.error-social-sign-up-first-passwords-off",
};

const CANCELLED_CONSENT = "access_denied";

function ownValue(
  map: Readonly<Record<string, string>>,
  code: string,
): string | undefined {
  return Object.hasOwn(map, code) ? map[code] : undefined;
}

interface SocialErrorInput {
  error: unknown;
  provider: unknown;
  providers: readonly ProviderOption[];
}

function messageWithPasswordsOn(
  input: SocialErrorInput,
): SocialErrorMessage | null {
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

export function socialErrorMessage({
  passwordEnabled = true,
  ...input
}: SocialErrorInput & {
  passwordEnabled?: boolean;
}): SocialErrorMessage | null {
  const message = messageWithPasswordsOn(input);
  if (message === null || passwordEnabled) {
    return message;
  }
  return {
    ...message,
    key: ownValue(PASSWORDS_OFF_KEYS, message.key) ?? message.key,
  };
}
