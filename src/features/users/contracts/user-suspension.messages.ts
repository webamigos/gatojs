export const USERS_MESSAGE_KEYS = [
  "error-ban-failed",
  "error-unban-failed",
  "error-send-reset-failed",
  "error-revoke-failed",
  "error-denied",
  "error-invalid-input",
  "error-reason-required",
  "error-reason-too-long",
  "error-impersonating",
  "error-user-not-found",
  "error-self",
  "error-superadmin-target",
  "error-already-suspended",
  "error-not-suspended",
] as const;

export type UsersMessageKey = (typeof USERS_MESSAGE_KEYS)[number];

const KNOWN_KEYS: readonly string[] = USERS_MESSAGE_KEYS;

export function isUsersMessageKey(value: string): value is UsersMessageKey {
  return KNOWN_KEYS.includes(value);
}

export const ACCOUNT_ACTION_MESSAGES = {
  impersonating: "error-impersonating",
  denied: "error-denied",
  notFound: "error-user-not-found",
  self: "error-self",
  superadminTarget: "error-superadmin-target",
  alreadySuspended: "error-already-suspended",
  notSuspended: "error-not-suspended",
} as const satisfies Record<string, UsersMessageKey>;

export function invalidInputKey(error: {
  issues: readonly { message: string }[];
}): UsersMessageKey {
  const message = error.issues[0]?.message ?? "";
  return isUsersMessageKey(message) ? message : "error-invalid-input";
}
