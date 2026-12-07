export const ACCOUNT_ERROR_CODES = [
  "account.name-invalid",
  "account.name-save-failed",
] as const;

export type AccountErrorCode = (typeof ACCOUNT_ERROR_CODES)[number];
