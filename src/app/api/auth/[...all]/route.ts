import { toNextJsHandler } from "better-auth/next-js";
import { magicLinkRateLimitRedirect } from "@/shared/lib/auth/magic-link-rate-limited";

async function handlers() {
  const { auth } = await import("@/shared/lib/auth");
  return toNextJsHandler(auth);
}

export async function GET(request: Request) {
  const response = await (await handlers()).GET(request);
  const { env } = await import("@/env");
  // WHY: better-auth's rate limiter answers before its hooks run, so only the route sees that 429.
  return (
    magicLinkRateLimitRedirect({ request, response, appUrl: env.APP_URL }) ??
    response
  );
}

export async function POST(request: Request) {
  return (await handlers()).POST(request);
}
