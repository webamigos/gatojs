import { headers } from "next/headers";
import { cache } from "react";
import { registerRequestMemo } from "@/shared/lib/request-memo";
import { registerRequestOrganizationReader } from "@/shared/lib/tenant-scope/request-organization";
import { currentRequestPrincipal } from "./request-principal";
import { assertSessionAllowed } from "./without-session";

type AuthoritativeSession = Awaited<
  ReturnType<typeof import("@/shared/lib/auth").auth.api.getSession>
>;

interface RequestAuthState {
  key: symbol;
  organizationId?: string;
}

const requestAuthState = cache((): RequestAuthState => ({ key: Symbol() }));

registerRequestOrganizationReader(() => requestAuthState().organizationId);

registerRequestMemo(cache(() => new Map<string, unknown>()));

async function readSessionOnce(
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

export async function readAuthoritativeSession(): Promise<AuthoritativeSession> {
  assertSessionAllowed();
  if (currentRequestPrincipal() !== null) {
    return null;
  }
  return readOnce(requestAuthGeneration());
}
