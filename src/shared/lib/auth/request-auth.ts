import { headers } from "next/headers";
import { cache } from "react";

type AuthoritativeSession = Awaited<
  ReturnType<typeof import("@/shared/lib/auth").auth.api.getSession>
>;

const requestAuthState = cache(() => ({ key: Symbol() }));

async function readSessionOnce(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the generation is the cache key
  _generation: symbol,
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

export function requestAuthGeneration(): symbol {
  return requestAuthState().key;
}

export function forgetRequestAuth(): void {
  requestAuthState().key = Symbol();
}

export function readAuthoritativeSession(): Promise<AuthoritativeSession> {
  return readOnce(requestAuthGeneration());
}
