import {
  magicLinkEmailForToken,
  needsSecondFactor,
} from "./magic-link-preview";
import { sameOriginErrorUrl } from "./magic-link-verify-error";
import { SECOND_FACTOR_REQUIRED } from "./two-factor-session-guard";

export async function secondFactorMagicLinkRedirect(input: {
  token: string | undefined;
  errorCallbackURL: string | undefined;
  appUrl: string;
  now: Date;
}): Promise<string | null> {
  if (input.token === undefined) {
    return null;
  }
  const email = await magicLinkEmailForToken(input.token, input.now);
  if (email === null || !(await needsSecondFactor(email))) {
    return null;
  }
  const location = sameOriginErrorUrl(input.errorCallbackURL, input.appUrl);
  location.searchParams.set("error", SECOND_FACTOR_REQUIRED);
  return location.toString();
}
