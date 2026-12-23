import { isAPIError } from "better-auth/api";
import { field } from "./organization-events";
import {
  GENERATE_BACKUP_CODES_PATH,
  TWO_FACTOR_DISABLE_PATH,
  VERIFY_BACKUP_CODE_PATH,
  VERIFY_TOTP_PATH,
} from "./two-factor-paths";

export type TwoFactorChange =
  "enabled" | "disabled" | "backup-codes-regenerated" | "backup-code-used";

export interface TwoFactorChangeInput {
  path: string;
  returned: unknown;
  sessionUser: { id: string; twoFactorEnabled?: boolean | null } | null;
  newSession: { userId: string; token: string } | null;
}

export function twoFactorChangeOf(
  input: TwoFactorChangeInput,
): TwoFactorChange | null {
  const { path, returned, sessionUser, newSession } = input;
  if (isAPIError(returned)) {
    return null;
  }
  const succeeded = field(returned, "status") === true;
  const signedIn = newSession !== null;
  const factorWasOn = sessionUser?.twoFactorEnabled === true;
  switch (path) {
    case VERIFY_TOTP_PATH:
      return signedIn && sessionUser !== null && !factorWasOn
        ? "enabled"
        : null;
    case TWO_FACTOR_DISABLE_PATH:
      return succeeded && factorWasOn ? "disabled" : null;
    case GENERATE_BACKUP_CODES_PATH:
      return succeeded ? "backup-codes-regenerated" : null;
    case VERIFY_BACKUP_CODE_PATH:
      return signedIn ? "backup-code-used" : null;
    default:
      return null;
  }
}
