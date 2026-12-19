import type { SocialErrorMessage } from "./social-error";
import { socialErrorFromSearchParams } from "./social-page-error";

export interface SignInPageMessages {
  error?: SocialErrorMessage;
  notice?: SocialErrorMessage;
}

const EMAIL_VERIFIED_KEY = "auth.email-verified";
const VERIFY_LINK_INVALID_KEY = "auth.error-verify-link-invalid";

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function signInPageMessages(query: {
  verified?: string | string[];
  error?: string | string[];
  provider?: string | string[];
}): SignInPageMessages {
  if (firstValue(query.verified) !== "1") {
    return { error: socialErrorFromSearchParams(query) };
  }
  if (firstValue(query.error) !== undefined) {
    return { error: { key: VERIFY_LINK_INVALID_KEY } };
  }
  return { notice: { key: EMAIL_VERIFIED_KEY } };
}
