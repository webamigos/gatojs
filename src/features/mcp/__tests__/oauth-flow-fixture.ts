import { auth } from "@/shared/lib/auth";
import type { AuthBrowser } from "@/test/integration/auth-browser";

export const ORIGIN = "http://localhost:3000";
export const RESOURCE = "http://localhost:3000/api/mcp";
export const REDIRECT_URI = "https://client.example/cb";
export const SCOPE = "mcp:read offline_access";
export const PASSWORD = "Password-123";
export const CODE_VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CODE_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

const OAUTH_MODELS = [
  "oauthClientAssertion",
  "oauthAccessToken",
  "oauthRefreshToken",
  "oauthConsent",
  "oauthClientResource",
  "oauthClient",
  "jwks",
];

export type Row = Record<string, unknown>;

export interface TokenAnswer {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  scope: string;
}

export async function rowsOf(model: string): Promise<Row[]> {
  const { adapter } = await auth.$context;
  return adapter.findMany<Row>({ model });
}

// WHY: the library reads its keys at most once in 30 seconds for an unknown key id, so a file that
// verifies tokens in several tests keeps the signing key between them.
export async function clearOauthTables({
  keepSigningKey = false,
}: { keepSigningKey?: boolean } = {}): Promise<void> {
  const { adapter } = await auth.$context;
  for (const model of OAUTH_MODELS) {
    if (model !== "jwks" || !keepSigningKey) {
      await adapter.deleteMany({ model, where: [] });
    }
  }
}

export function send(
  path: string,
  init: { method?: string; body?: unknown; headers?: HeadersInit } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
}

export function register(body: Row = {}): Promise<Response> {
  return send("/oauth2/register", {
    method: "POST",
    body: {
      client_name: "Claude",
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code", "refresh_token"],
      token_endpoint_auth_method: "none",
      ...body,
    },
  });
}

export async function registeredClientId(metadata: Row = {}): Promise<string> {
  const response = await register(metadata);
  const body = (await response.json().catch(() => ({}))) as Row;
  if (response.status !== 201) {
    throw new Error(
      `registration answered ${response.status} ${JSON.stringify(body)}`,
    );
  }
  return String(body.client_id);
}

export function sendForm(
  path: string,
  form: Record<string, string>,
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: ORIGIN,
      },
      body: new URLSearchParams(form).toString(),
    }),
  );
}

export function token(form: Record<string, string>): Promise<Response> {
  return sendForm("/oauth2/token", form);
}

export function exchangeCode(
  clientId: string,
  code: string,
  extra: Record<string, string> = {},
): Promise<Response> {
  return token({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    code_verifier: CODE_VERIFIER,
    redirect_uri: REDIRECT_URI,
    resource: RESOURCE,
    ...extra,
  });
}

export function refresh(
  clientId: string,
  refreshToken: string,
): Promise<Response> {
  return token({
    grant_type: "refresh_token",
    client_id: clientId,
    refresh_token: refreshToken,
    resource: RESOURCE,
  });
}

export function authorizePath(
  clientId: string,
  redirectUri: string = REDIRECT_URI,
): string {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: SCOPE,
    state: "state-1",
    code_challenge: CODE_CHALLENGE,
    code_challenge_method: "S256",
    resource: RESOURCE,
  });
  return `/oauth2/authorize?${query.toString()}`;
}

export async function nextAddress(response: Response): Promise<URL | null> {
  const location = response.headers.get("location");
  if (location !== null) {
    return new URL(location, ORIGIN);
  }
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { url?: unknown } | null;
  return typeof body?.url === "string" ? new URL(body.url, ORIGIN) : null;
}

export async function codeOf(response: Response): Promise<string | null> {
  return (await nextAddress(response))?.searchParams.get("code") ?? null;
}

export async function signedQueryFor(
  browser: AuthBrowser,
  clientId: string,
): Promise<string> {
  const address = await nextAddress(await browser.get(authorizePath(clientId)));
  return address?.search.slice(1) ?? "";
}

export async function storeConsent(input: {
  clientId: string;
  userId: string;
  organizationId: string | null;
}): Promise<void> {
  const { adapter } = await auth.$context;
  await adapter.create({
    model: "oauthConsent",
    data: {
      clientId: input.clientId,
      userId: input.userId,
      referenceId: input.organizationId,
      scopes: ["mcp:read", "offline_access"],
      resources: [RESOURCE],
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
}

export async function storedCodes(): Promise<number> {
  const rows = await rowsOf("verification");
  return rows.filter((row) =>
    String(row.value).includes('"type":"authorization_code"'),
  ).length;
}

export async function tokensFor(
  browser: AuthBrowser,
  clientId: string,
): Promise<TokenAnswer> {
  const code = await codeOf(await browser.get(authorizePath(clientId)));
  const response = await exchangeCode(clientId, code ?? "missing");
  if (response.status !== 200) {
    throw new Error(`the token endpoint answered ${response.status}`);
  }
  return (await response.json()) as TokenAnswer;
}
