import type { SocialErrorMessage } from "./social-error";
import { socialErrorFromSearchParams } from "./social-page-error";
import { magicLinkErrorMessage } from "./magic-link-error";

export interface SignInPageMessages {
  error?: SocialErrorMessage;
  notice?: SocialErrorMessage;
}

const EMAIL_VERIFIED_KEY = "auth.email-verified";
const VERIFY_LINK_INVALID_KEY = "auth.error-verify-link-invalid";
const MAGIC_LINK_METHOD = "magic-link";

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function errorMessage(
  query: {
    method?: string | string[];
    error?: string | string[];
    provider?: string | string[];
  },
  passwordEnabled: boolean | undefined,
): SocialErrorMessage | undefined {
  if (firstValue(query.method) === MAGIC_LINK_METHOD) {
    return magicLinkErrorMessage(firstValue(query.error)) ?? undefined;
  }
  return socialErrorFromSearchParams(query, passwordEnabled);
}

export function signInPageMessages(
  query: {
    verified?: string | string[];
    method?: string | string[];
    error?: string | string[];
    provider?: string | string[];
  },
  passwordEnabled?: boolean,
): SignInPageMessages {
  if (firstValue(query.verified) !== "1") {
    const error = errorMessage(query, passwordEnabled);
    return error ? { error } : {};
  }
  if (firstValue(query.error) !== undefined) {
    return { error: { key: VERIFY_LINK_INVALID_KEY } };
  }
  return { notice: { key: EMAIL_VERIFIED_KEY } };
}
