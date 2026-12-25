import { headers } from "next/headers";
import { cache } from "react";
import { registerRequestOrganizationReader } from "@/shared/lib/tenant-scope/request-organization";
import { currentRequestPrincipal } from "./request-principal";

type AuthoritativeSession = Awaited<
  ReturnType<typeof import("@/shared/lib/auth").auth.api.getSession>
>;

interface RequestAuthState {
  key: symbol;
  organizationId?: string;
}

const requestAuthState = cache((): RequestAuthState => ({ key: Symbol() }));

registerRequestOrganizationReader(() => requestAuthState().organizationId);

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
  const state = requestAuthState();
  state.key = Symbol();
  state.organizationId = undefined;
}

export function rememberRequestOrganization(
  generation: symbol,
  organizationId: string,
): void {
  const state = requestAuthState();
  if (state.key === generation) {
    state.organizationId = organizationId;
  }
}

export function readAuthoritativeSession(): Promise<AuthoritativeSession> {
  if (currentRequestPrincipal() !== null) {
    return Promise.resolve(null);
  }
  return readOnce(requestAuthGeneration());
}
