export interface AuthErrorLike {
  code?: string;
}

export const AUTH_ERROR_MESSAGE_KEYS: Readonly<Record<string, string>> = {
  SIGNUP_DISABLED: "core.auth-errors.signup-disabled",
  SIGNUP_HANDLER_FAILED: "core.auth-errors.signup-handler-failed",
  INVITATION_INVALID: "core.auth-errors.invitation-invalid",
  APP_NOT_CONFIGURED: "core.auth-errors.app-not-configured",
  ORGANIZATION_ADMIN_REQUIRED: "core.auth-errors.organization-admin-required",
  USER_ALREADY_EXISTS: "core.auth-errors.user-already-exists",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "core.auth-errors.user-already-exists",
  PASSWORD_TOO_LONG: "core.auth-errors.password-too-long",
  INVALID_NAME: "core.auth-errors.invalid-name",
  INVALID_IMAGE: "core.auth-errors.invalid-image",
  ORGANIZATION_ALREADY_EXISTS: "core.auth-errors.organization-already-exists",
  ORGANIZATION_SLUG_ALREADY_TAKEN:
    "core.auth-errors.organization-already-exists",
  YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION:
    "core.auth-errors.organization-create-forbidden",
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION:
    "core.auth-errors.already-member",
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION:
    "core.auth-errors.already-invited",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION:
    "core.auth-errors.invite-forbidden",
  INVITATION_LIMIT_REACHED: "core.auth-errors.invitation-limit",
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: "core.auth-errors.membership-limit",
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER:
    "core.auth-errors.member-remove-forbidden",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER:
    "core.auth-errors.last-owner",
  INVALID_ORGANIZATION_ROLE: "core.auth-errors.invalid-role",
  ROLE_NOT_ASSIGNABLE: "core.auth-errors.role-not-assignable",
  ACCOUNT_PAGE_ONLY: "core.auth-errors.account-page-only",
  SESSION_EXPIRED: "core.errors.session-expired",
  IMPERSONATION_BLOCKED: "core.errors.impersonation-blocked",
  BANNED_USER: "auth.error-suspended",
  PASSWORD_SIGN_IN_DISABLED: "auth.error-password-sign-in-disabled",
  SECOND_FACTOR_REQUIRED: "auth.error-second-factor",
  TWO_FACTOR_NEEDS_PASSWORD: "auth.error-two-factor-remove-password",
  TWO_FACTOR_EMAIL_NOT_VERIFIED: "auth.error-two-factor-email-not-verified",
  TWO_FACTOR_PASSWORD_MISSING: "auth.two-factor-needs-password",
  PASSWORD_TOO_SHORT: "auth.error-password-too-short",
  INVALID_EMAIL: "auth.error-invalid-email",
  SIGNUP_FIELD_INVALID: "auth.error-signup-field-invalid",
  SIGNUP_CONSENT_OUTDATED: "auth.error-consent-outdated",
};

export function authErrorMessageKey(
  error: AuthErrorLike | null | undefined,
): string | null {
  const code = error?.code;
  if (typeof code !== "string") {
    return null;
  }
  return Object.hasOwn(AUTH_ERROR_MESSAGE_KEYS, code)
    ? AUTH_ERROR_MESSAGE_KEYS[code]
    : null;
}
