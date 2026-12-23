import { authErrorMessageKey } from "@/shared/lib/auth/error-messages";
import { twoFactorErrorKey } from "./two-factor-error";

const ALREADY_ON_KEY = "auth.error-two-factor-already-on";

const ACCOUNT_KEYS: Readonly<Record<string, string>> = {
  INVALID_PASSWORD: "auth.error-two-factor-password",
  TOTP_ALREADY_ENABLED: ALREADY_ON_KEY,
  TWO_FACTOR_NOT_PENDING: ALREADY_ON_KEY,
};

export function twoFactorAccountErrorKey(error: {
  code?: string;
  status?: number;
}): string {
  const { code } = error;
  if (code !== undefined && Object.hasOwn(ACCOUNT_KEYS, code)) {
    return ACCOUNT_KEYS[code];
  }
  return authErrorMessageKey(error) ?? twoFactorErrorKey(error);
}
