export const TWO_FACTOR_ENABLE_PATH = "/two-factor/enable";
export const TWO_FACTOR_DISABLE_PATH = "/two-factor/disable";
export const VERIFY_TOTP_PATH = "/two-factor/verify-totp";
export const VERIFY_BACKUP_CODE_PATH = "/two-factor/verify-backup-code";
export const GENERATE_BACKUP_CODES_PATH = "/two-factor/generate-backup-codes";

export const TWO_FACTOR_AUTH_PATHS: ReadonlySet<string> = new Set([
  TWO_FACTOR_ENABLE_PATH,
  TWO_FACTOR_DISABLE_PATH,
  VERIFY_TOTP_PATH,
  VERIFY_BACKUP_CODE_PATH,
  GENERATE_BACKUP_CODES_PATH,
]);
