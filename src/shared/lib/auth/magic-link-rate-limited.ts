import { MAGIC_LINK_VERIFY_PATH } from "./magic-link-paths";
import { sameOriginErrorUrl } from "./magic-link-verify-error";

const VERIFY_PATHNAME = `/api/auth${MAGIC_LINK_VERIFY_PATH}`;
const RETRY_HEADERS = ["Retry-After", "X-Retry-After"];

function singleValue(params: URLSearchParams, key: string): string | undefined {
  const values = params.getAll(key);
  return values.length === 1 ? values[0] : undefined;
}

export function magicLinkRateLimitRedirect(input: {
  request: Request;
  response: Response;
  appUrl: string;
}): Response | null {
  const { request, response, appUrl } = input;
  if (response.status !== 429 || request.method !== "GET") {
    return null;
  }
  const { pathname, searchParams } = new URL(request.url);
  if (pathname !== VERIFY_PATHNAME) {
    return null;
  }
  const location = sameOriginErrorUrl(
    singleValue(searchParams, "errorCallbackURL"),
    appUrl,
  );
  location.searchParams.set("error", "RATE_LIMITED");
  const headers = new Headers({
    "Cache-Control": "no-store",
    Location: location.toString(),
  });
  for (const name of RETRY_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  return new Response(null, { status: 302, headers });
}
