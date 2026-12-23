export const USERS_ERROR_CODES = [
  "users.invite-failed",
  "users.invite-email-exists",
  "users.impersonation-start-failed",
  "users.impersonation-no-organization",
  "users.ban-failed",
  "users.unban-failed",
  "users.send-reset-failed",
  "users.revoke-failed",
  "users.reason-required",
  "users.reason-too-long",
  "users.impersonating",
  "users.user-not-found",
  "users.self",
  "users.superadmin-target",
  "users.already-suspended",
  "users.not-suspended",
  "users.last-admin",
  "users.set-role-failed",
  "users.remove-failed",
  "users.last-owner",
  "users.role-not-assignable",
  "users.not-a-member",
  "users.owner-role-locked",
  "users.set-organization-role-failed",
  "users.reset-two-factor-failed",
  "users.two-factor-not-enabled",
] as const;

export type UsersErrorCode = (typeof USERS_ERROR_CODES)[number];

const KNOWN_CODES: readonly string[] = USERS_ERROR_CODES;

export function isUsersErrorCode(value: string): value is UsersErrorCode {
  return KNOWN_CODES.includes(value);
}
