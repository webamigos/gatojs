const GENERIC_KEY = "auth.error-two-factor-generic";
const RATE_LIMITED_KEY = "auth.error-two-factor-rate-limited";
const LOCKED_KEY = "auth.error-two-factor-locked";
const EXPIRED_KEY = "auth.error-two-factor-expired";

const ACCOUNT_LOCKED = "ACCOUNT_TEMPORARILY_LOCKED";
const TRY_AGAIN = "TWO_FACTOR_TRY_AGAIN";
const TOO_MANY_REQUESTS = 429;

const KEYS: Readonly<Record<string, string>> = {
  INVALID_CODE: "auth.error-two-factor-code",
  INVALID_BACKUP_CODE: "auth.error-two-factor-backup-code",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: EXPIRED_KEY,
  INVALID_TWO_FACTOR_COOKIE: EXPIRED_KEY,
  TOTP_NOT_ENABLED: EXPIRED_KEY,
  BACKUP_CODES_NOT_ENABLED: EXPIRED_KEY,
  [ACCOUNT_LOCKED]: LOCKED_KEY,
  [TRY_AGAIN]: "auth.error-two-factor-try-again",
  BANNED_USER: "auth.error-suspended",
};

export function twoFactorErrorKey(error: {
  code?: string;
  status?: number;
}): string {
  const { code, status } = error;
  if (
    status === TOO_MANY_REQUESTS &&
    code !== ACCOUNT_LOCKED &&
    code !== TRY_AGAIN
  ) {
    return RATE_LIMITED_KEY;
  }
  return code !== undefined && Object.hasOwn(KEYS, code)
    ? KEYS[code]
    : GENERIC_KEY;
}
