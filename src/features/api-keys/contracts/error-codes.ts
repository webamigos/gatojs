export const API_KEYS_ERROR_CODES = [
  "api-keys.create-failed",
  "api-keys.limit-reached",
  "api-keys.expiry-out-of-range",
  "api-keys.revoke-failed",
  "api-keys.delete-failed",
  "api-keys.key-not-found",
] as const;

export type ApiKeysErrorCode = (typeof API_KEYS_ERROR_CODES)[number];
