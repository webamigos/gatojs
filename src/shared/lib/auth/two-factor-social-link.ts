import type { BetterAuthOptions } from "better-auth";
import { getOAuthState } from "better-auth/api";
import {
  readSecondFactorOn,
  SECOND_FACTOR_REQUIRED,
  SECOND_FACTOR_REQUIRED_MESSAGE,
} from "./two-factor-session-guard";

type ValidateUserInfo = NonNullable<
  NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]
>;

// WHY: better-auth reports link-account for both a sign-in that matches by email and a link
// started from a session; only the second one has the session's user in the OAuth state.
async function isLinkFromSession(userId: string): Promise<boolean> {
  const state = await getOAuthState();
  return state?.link?.userId === userId;
}

export function refuseLinkWithoutSecondFactor(
  settingOn: boolean,
): ValidateUserInfo {
  return async ({ user, source }) => {
    if (
      !settingOn ||
      source.action !== "link-account" ||
      typeof user.id !== "string" ||
      (await isLinkFromSession(user.id)) ||
      !(await readSecondFactorOn({ settingOn, userId: user.id }))
    ) {
      return undefined;
    }
    return {
      error: SECOND_FACTOR_REQUIRED,
      errorDescription: SECOND_FACTOR_REQUIRED_MESSAGE,
    };
  };
}
