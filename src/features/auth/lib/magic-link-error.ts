export interface MagicLinkErrorMessage {
  key: string;
}

const GENERIC_KEY = "auth.error-magic-link-generic";

const KEYS: Readonly<Record<string, string>> = {
  INVALID_TOKEN: "auth.error-magic-link-invalid",
  SIGNUP_DISABLED: "core.auth-errors.signup-disabled",
  INVITATION_INVALID: "core.auth-errors.invitation-invalid",
  SIGNUP_HANDLER_FAILED: "core.auth-errors.signup-handler-failed",
  IMPERSONATION_BLOCKED: "auth.error-magic-link-impersonating",
  SECOND_FACTOR_REQUIRED: "auth.error-second-factor",
  RATE_LIMITED: "auth.error-magic-link-rate-limited",
};

export function knownMagicLinkErrorMessage(
  code: unknown,
): MagicLinkErrorMessage | null {
  if (typeof code === "string" && Object.hasOwn(KEYS, code)) {
    return { key: KEYS[code] };
  }
  return null;
}

export function magicLinkErrorMessage(
  error: unknown,
): MagicLinkErrorMessage | null {
  const code = Array.isArray(error) ? error[0] : error;
  if (code === undefined || code === null) {
    return null;
  }
  return knownMagicLinkErrorMessage(code) ?? { key: GENERIC_KEY };
}
