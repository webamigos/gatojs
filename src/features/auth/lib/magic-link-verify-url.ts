import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/shared/lib/auth/magic-link-url";
import {
  localizedNextPath,
  withNextParam,
} from "@/shared/lib/auth/safe-next-path";

const VERIFY_PATH = "/api/auth/magic-link/verify";
const ERROR_CALLBACK_PATH = "/sign-in?method=magic-link";

export function magicLinkVerifyUrl(input: {
  token: string;
  next: unknown;
  locale: Locale;
  homePath: string;
}): string {
  const params = new URLSearchParams({
    token: input.token,
    callbackURL: localizedNextPath(
      input.next,
      localizedPath(input.locale, ""),
      input.homePath,
    ),
    newUserCallbackURL: localizedPath(input.locale, input.homePath),
    errorCallbackURL: localizedPath(
      input.locale,
      withNextParam(ERROR_CALLBACK_PATH, input.next),
    ),
  });
  return `${VERIFY_PATH}?${params.toString()}`;
}
