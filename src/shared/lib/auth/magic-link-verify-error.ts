import { isAPIError } from "better-auth/api";

const FALLBACK_ERROR_PATH = "/sign-in?method=magic-link";

function codeOf(returned: unknown): string | null {
  if (!isAPIError(returned)) {
    return null;
  }
  const code = (returned.body as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && code !== "" ? code : null;
}

export function sameOriginErrorUrl(
  candidate: string | undefined,
  appUrl: string,
): URL {
  const fallback = new URL(FALLBACK_ERROR_PATH, appUrl);
  if (candidate === undefined || !URL.canParse(candidate, appUrl)) {
    return fallback;
  }
  const url = new URL(candidate, appUrl);
  return url.origin === fallback.origin ? url : fallback;
}

export function magicLinkVerifyErrorLocation(input: {
  returned: unknown;
  errorCallbackURL: string | undefined;
  appUrl: string;
}): string | null {
  const code = codeOf(input.returned);
  if (code === null) {
    return null;
  }
  const location = sameOriginErrorUrl(input.errorCallbackURL, input.appUrl);
  location.searchParams.set("error", code);
  return location.toString();
}
