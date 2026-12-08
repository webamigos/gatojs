import { isUsersErrorCode, type UsersErrorCode } from "./error-codes";

export const ACCOUNT_ACTION_CODES = {
  impersonating: "users.impersonating",
  denied: "core.denied",
  notFound: "users.user-not-found",
  self: "users.self",
  superadminTarget: "users.superadmin-target",
  alreadySuspended: "users.already-suspended",
  notSuspended: "users.not-suspended",
  lastAdmin: "users.last-admin",
  lastOwner: "users.last-owner",
} as const satisfies Record<string, UsersErrorCode | "core.denied">;

export function invalidInputCode(error: {
  issues: readonly { message: string }[];
}): UsersErrorCode | "core.invalid-input" {
  const message = error.issues[0]?.message ?? "";
  return isUsersErrorCode(message) ? message : "core.invalid-input";
}
