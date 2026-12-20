import { headers } from "next/headers";
import { cache } from "react";

type AuthoritativeSession = Awaited<
  ReturnType<typeof import("@/shared/lib/auth").auth.api.getSession>
>;

const requestAuthState = cache(() => ({ generation: 0 }));

async function readSessionOnce(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the generation is the cache key
  _generation: number,
): Promise<AuthoritativeSession> {
  const requestHeaders = await headers();
  const { auth } = await import("@/shared/lib/auth");
  // WHY: the active org is switched server-side, so the 5-minute cookie cache can hold a stale one.
  return auth.api.getSession({
    headers: requestHeaders,
    query: { disableCookieCache: true },
  });
}

const readOnce = cache(readSessionOnce);

export function requestAuthGeneration(): number {
  return requestAuthState().generation;
}

export function forgetRequestAuth(): void {
  requestAuthState().generation += 1;
}

export function readAuthoritativeSession(): Promise<AuthoritativeSession> {
  return readOnce(requestAuthGeneration());
}
