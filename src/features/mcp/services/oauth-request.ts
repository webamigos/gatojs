import {
  getOAuthProviderState,
  verifyOAuthQueryParams,
} from "@better-auth/oauth-provider";

const CLEARED_SESSION_PARAMETER = "ba_pl";

export interface OAuthRequest {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  clearedSessionId: string | null;
}

function parseRequest(
  query: string,
  clearedSessionId: string | null,
): OAuthRequest | null {
  const parameters = new URLSearchParams(query);
  const clientId = parameters.get("client_id");
  const redirectUri = parameters.get("redirect_uri");
  if (clientId === null || redirectUri === null) {
    return null;
  }
  const scopes = parameters.get("scope")?.split(" ") ?? [];
  return { clientId, redirectUri, scopes, clearedSessionId };
}

export async function signedOAuthRequest(
  oauthQuery: string,
  secret: string,
): Promise<OAuthRequest | null> {
  if (!(await verifyOAuthQueryParams(oauthQuery, secret))) {
    return null;
  }
  const clearedSessionId = new URLSearchParams(oauthQuery).get(
    CLEARED_SESSION_PARAMETER,
  );
  return parseRequest(oauthQuery, clearedSessionId);
}

export async function currentOAuthRequest(): Promise<OAuthRequest | null> {
  const state = await getOAuthProviderState();
  if (!state?.query) {
    return null;
  }
  return parseRequest(state.query, state.postLoginClearedForSession ?? null);
}
