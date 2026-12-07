export const AUTH_ERROR_CODES = ["auth.password-change-failed"] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];
