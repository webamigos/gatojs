import { isAPIError } from "better-auth/api";

const FALLBACK_ERROR_PATH = "/sign-in?method=magic-link";

function codeOf(returned: unknown): string | null {
  if (!isAPIError(returned)) {
    return null;
  }
  const code = (returned.body as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && code !== "" ? code : null;
}

function sameOriginUrl(candidate: string | undefined, appUrl: string): URL {
  const fallback = new URL(FALLBACK_ERROR_PATH, appUrl);
  if (candidate === undefined) {
    return fallback;
  }
  try {
    const url = new URL(candidate, appUrl);
    return url.origin === fallback.origin ? url : fallback;
  } catch (error) {
    if (error instanceof TypeError) {
      return fallback;
    }
    throw error;
  }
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
  const location = sameOriginUrl(input.errorCallbackURL, input.appUrl);
  location.searchParams.set("error", code);
  return location.toString();
}
