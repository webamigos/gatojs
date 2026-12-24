import { defaultLocale } from "@/i18n/config";
import { magicLinkLandingUrl } from "./magic-link-url";
import { nextDestination, safeNextPath } from "./safe-next-path";

const SAME_ORIGIN = "same-origin";

export function magicLinkLandingRedirect(input: {
  request: Request | undefined;
  token: string | undefined;
  callbackURL: string | undefined;
  appUrl: string;
  homePath: string;
}): string | null {
  // WHY: old browsers and plain http send no Sec-Fetch-Site; refusing them would lock those users out.
  const fetchSite = input.request?.headers.get("sec-fetch-site") ?? SAME_ORIGIN;
  if (input.token === undefined || fetchSite === SAME_ORIGIN) {
    return null;
  }
  const next = safeNextPath(input.callbackURL, input.homePath);
  return magicLinkLandingUrl({
    appUrl: input.appUrl,
    locale: nextDestination(next).locale ?? defaultLocale,
    token: input.token,
    next,
  });
}
