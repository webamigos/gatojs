import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff(
        "api-keys",
        "audit-logs",
        "encryption",
        "jobs",
        "legal",
        "mail-resend",
        "mail-ses",
        "storage",
        "uploads",
        "webhooks",
      ),
    },
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import {
  authorizePath,
  clearOauthTables,
  codeOf,
  exchangeCode,
  nextAddress,
  PASSWORD,
  refresh,
  register,
  registeredClientId,
  RESOURCE,
  rowsOf,
  send,
  sendForm,
  signedQueryFor,
  storeConsent,
  token,
  tokensFor,
} from "./oauth-flow-fixture";

const ANNA = "anna@example.com";
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let annaId: string;
let organizationId: string;
let browser: AuthBrowser;

async function connectedClient(): Promise<string> {
  const clientId = await registeredClientId();
  await storeConsent({ clientId, userId: annaId, organizationId });
  return clientId;
}

function jwtPart(jwt: string, index: number): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(jwt.split(".")[index] ?? "", "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

beforeEach(async () => {
  await resetDatabase();
  await clearOauthTables();
  annaId = (
    await createPasswordUser({
      email: ANNA,
      password: PASSWORD,
      factor: "none",
    })
  ).id;
  organizationId = (
    await createOrganization({
      name: "Alfa",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: annaId, role: "owner" }],
    })
  ).id;
  browser = openAuthBrowser(auth.handler);
  const signedIn = await browser.post("/sign-in/email", {
    email: ANNA,
    password: PASSWORD,
  });
  expect(signedIn.status).toBe(200);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the authorization server in a project without the other optional modules", () => {
  it("agrees with the Prisma schema, plugins included", async () => {
    const context = await auth.$context;

    expect(context.hasPlugin("jwt")).toBe(true);
    expect(context.hasPlugin("oauth-provider")).toBe(true);
    expect(context.hasPlugin("gato-mcp-guard")).toBe(true);
    await expect(
      Promise.resolve(context.explicitSchemaCheck?.()),
    ).resolves.toBeUndefined();
  });

  it("registers a client without a session under a native UUID and links it to the resource", async () => {
    const response = await register();

    expect(response.status).toBe(201);
    const { client_id: clientId } = (await response.json()) as {
      client_id: string;
    };
    expect(await rowsOf("oauthClient")).toEqual([
      expect.objectContaining({
        id: expect.stringMatching(UUID_V4),
        clientId,
        userId: null,
        redirectUris: ["https://client.example/cb"],
      }),
    ]);
    expect(await rowsOf("oauthClientResource")).toEqual([
      expect.objectContaining({ clientId, resourceId: RESOURCE }),
    ]);
  });

  it.each(["mcp:write", "mcp:read mcp:write", "openid", "admin"])(
    "refuses a registration that asks for the scope %s",
    async (scope) => {
      const response = await register({ scope });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_scope" });
      expect(await rowsOf("oauthClient")).toEqual([]);
    },
  );

  it("asks an unknown app for the user's consent instead of giving a code", async () => {
    const clientId = await registeredClientId();

    const address = await nextAddress(
      await browser.get(authorizePath(clientId)),
    );

    expect(address?.pathname).toBe("/oauth/consent");
    expect(address?.searchParams.get("code")).toBeNull();
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    const clientId = await connectedClient();

    const address = await nextAddress(
      await openAuthBrowser(auth.handler).get(authorizePath(clientId)),
    );

    expect(address?.pathname).toBe("/sign-in");
    expect(address?.searchParams.get("code")).toBeNull();
  });

  it("signs a token for this resource and user that lives 900 seconds", async () => {
    const clientId = await connectedClient();

    const answer = await tokensFor(browser, clientId);

    expect(answer).toMatchObject({
      expires_in: 900,
      token_type: "Bearer",
      scope: "mcp:read offline_access",
    });
    const claims = jwtPart(answer.access_token, 1);
    expect(claims).toMatchObject({
      iss: "http://localhost:3000/api/auth",
      aud: "http://localhost:3000/api/mcp",
      sub: annaId,
      azp: clientId,
      scope: "mcp:read offline_access",
    });
    expect(Number(claims.exp) - Number(claims.iat)).toBe(900);
  });

  it("signs tokens with a key it publishes, without the private part", async () => {
    const { access_token: accessToken } = await tokensFor(
      browser,
      await connectedClient(),
    );

    const response = await send("/jwks");
    const { keys } = (await response.json()) as {
      keys: (JsonWebKey & { kid: string })[];
    };
    const key = keys.find(({ kid }) => kid === jwtPart(accessToken, 0).kid);
    const [header, payload, signature = ""] = accessToken.split(".");

    expect(keys).toHaveLength(1);
    expect(key).not.toHaveProperty("d");
    expect(
      verify(
        null,
        Buffer.from(`${header}.${payload}`),
        createPublicKey({ key: key ?? {}, format: "jwk" }),
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });

  it("gives no token for another resource", async () => {
    const clientId = await connectedClient();
    const code = await codeOf(await browser.get(authorizePath(clientId)));
    expect(code).not.toBeNull();

    const response = await exchangeCode(clientId, code ?? "", {
      resource: "https://other.example/api/mcp",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_target" });
  });

  it("accepts a code once and drops the tokens of a code that is used again", async () => {
    const clientId = await connectedClient();
    const code =
      (await codeOf(await browser.get(authorizePath(clientId)))) ?? "";
    const first = await exchangeCode(clientId, code);
    expect(first.status).toBe(200);
    const { refresh_token: refreshToken } = (await first.json()) as {
      refresh_token: string;
    };

    const second = await exchangeCode(clientId, code);

    expect(second.status).toBe(400);
    expect(await second.json()).toMatchObject({ error: "invalid_grant" });
    expect((await refresh(clientId, refreshToken)).status).toBe(400);
  });

  it("refuses a refresh token used twice in a row and ends the whole connection", async () => {
    const clientId = await connectedClient();
    const { refresh_token: first } = await tokensFor(browser, clientId);
    const rotated = await refresh(clientId, first);
    expect(rotated.status).toBe(200);
    const { refresh_token: second } = (await rotated.json()) as {
      refresh_token: string;
    };

    const reused = await refresh(clientId, first);

    expect(reused.status).toBe(400);
    expect(await reused.json()).toMatchObject({ error: "invalid_grant" });
    expect((await refresh(clientId, second)).status).toBe(400);
  });

  it("does not know the client_credentials grant", async () => {
    const response = await token({
      grant_type: "client_credentials",
      client_id: await registeredClientId(),
      resource: RESOURCE,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "unsupported_grant_type",
    });
  });

  it("advertises only the two grants of a person", async () => {
    const response = await send("/.well-known/oauth-authorization-server");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      issuer: "http://localhost:3000/api/auth",
      grant_types_supported: ["authorization_code", "refresh_token"],
      scopes_supported: ["mcp:read", "offline_access"],
      code_challenge_methods_supported: ["S256"],
    });
  });
});

describe("what the authorization server stores", () => {
  it("keeps no client secret, refresh token or signing key in clear text", async () => {
    const confidential = await register({
      token_endpoint_auth_method: "client_secret_basic",
    });
    const { client_secret: secret } = (await confidential.json()) as {
      client_secret: string;
    };
    expect(secret.length).toBeGreaterThan(20);
    const { refresh_token: refreshToken } = await tokensFor(
      browser,
      await connectedClient(),
    );

    const clients = JSON.stringify(await rowsOf("oauthClient"));
    const tokens = JSON.stringify(await rowsOf("oauthRefreshToken"));
    const [key] = await rowsOf("jwks");

    expect(clients).not.toContain(secret);
    expect(tokens).not.toContain(refreshToken);
    expect(tokens).toContain(annaId);
    expect(String(key?.privateKey)).not.toMatch(/"d\\?"\s*:/);
  });

  it("removes the connections of a deleted user and keeps the client", async () => {
    const clientId = await connectedClient();
    await tokensFor(browser, clientId);
    expect(await rowsOf("oauthRefreshToken")).toHaveLength(1);

    await prisma.user.delete({ where: { id: annaId } });

    expect(await rowsOf("oauthConsent")).toEqual([]);
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
    expect(await rowsOf("oauthClient")).toHaveLength(1);
  });
});

describe("session tokens stay out of reach of scripts", () => {
  it.each(["/token", "/token?x=1"])(
    "answers 404 for GET %s with a session",
    async (path) => {
      const response = await browser.get(path);

      expect(response.status).toBe(404);
      expect(await response.text()).not.toMatch(/eyJ/);
    },
  );

  it("adds no signed token to a session read", async () => {
    const response = await browser.get("/get-session");

    expect(((await response.json()) as { user: { id: string } }).user.id).toBe(
      annaId,
    );
    expect(response.headers.has("set-auth-jwt")).toBe(false);
    expect((await auth.$context).hasPlugin("jwt")).toBe(true);
  });
});

describe("the management endpoints of the library are closed", () => {
  it("does not let a signed-in user create a client past the registration rules", async () => {
    const response = await browser.post("/oauth2/create-client", {
      client_name: "x".repeat(101),
      redirect_uris: ["https://client.example/cb"],
    });

    expect(response.status).toBe(404);
    expect(await rowsOf("oauthClient")).toEqual([]);
  });

  it("does not let a signed-in user widen or read a stored consent", async () => {
    const clientId = await connectedClient();
    const [consent] = await rowsOf("oauthConsent");

    const answers = [
      await browser.get(`/oauth2/get-consent?id=${String(consent?.id)}`),
      await browser.get("/oauth2/get-consents"),
      await browser.post("/oauth2/update-consent", {
        id: consent?.id,
        update: { scopes: ["mcp:read"] },
      }),
      await browser.post("/oauth2/delete-consent", { id: consent?.id }),
    ];

    expect(answers.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    expect(await rowsOf("oauthConsent")).toEqual([
      expect.objectContaining({
        clientId,
        scopes: ["mcp:read", "offline_access"],
      }),
    ]);
  });

  it.each([
    ["GET", "/oauth2/get-client?client_id=client-1"],
    ["GET", "/oauth2/get-clients"],
    ["GET", "/oauth2/public-client?client_id=client-1"],
    ["GET", "/oauth2/userinfo"],
    ["GET", "/oauth2/end-session"],
    ["GET", "/admin/oauth2/resources"],
  ])("answers 404 for %s %s with a session", async (_method, path) => {
    expect((await browser.get(path)).status).toBe(404);
  });

  it.each([
    ["/oauth2/update-client", { client_id: "client-1", update: {} }],
    ["/oauth2/delete-client", { client_id: "client-1" }],
    ["/oauth2/client/rotate-secret", { client_id: "client-1" }],
    [
      "/oauth2/client/rotate-keys",
      {
        client_assertion: "a",
        client_assertion_type: "b",
        jwks: { keys: [{ kty: "OKP" }] },
      },
    ],
    ["/oauth2/public-client-prelogin", { client_id: "client-1" }],
    ["/admin/oauth2/create-client", { redirect_uris: ["https://a.example/"] }],
    ["/admin/oauth2/resources", { identifier: "https://a.example/api/mcp" }],
  ])("answers 404 for POST %s with a session", async (path, body) => {
    expect((await browser.post(path, body)).status).toBe(404);
  });

  it.each([
    ["/oauth2/end-session", { client_id: "client-1" }],
    ["/oauth2/end-session/confirm", { action: "confirm" }],
  ])("answers 404 for a form sent to %s", async (path, form) => {
    expect((await sendForm(path, form)).status).toBe(404);
  });
});

describe("a sign-in that carries a signed OAuth query", () => {
  it("continues to the client with a code when the consent exists", async () => {
    const clientId = await connectedClient();
    const visitor = openAuthBrowser(auth.handler);
    const oauthQuery = await signedQueryFor(visitor, clientId);

    const response = await visitor.post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
      oauth_query: oauthQuery,
    });

    const address = await nextAddress(response);
    expect(address?.origin).toBe("https://client.example");
    expect(address?.searchParams.get("state")).toBe("state-1");
    const exchanged = await exchangeCode(
      clientId,
      address?.searchParams.get("code") ?? "missing",
    );
    expect(exchanged.status).toBe(200);
  });

  it("refuses a query somebody changed", async () => {
    const clientId = await connectedClient();
    const visitor = openAuthBrowser(auth.handler);
    const oauthQuery = await signedQueryFor(visitor, clientId);

    const response = await visitor.post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
      oauth_query: oauthQuery.replace("state-1", "state-2"),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_signature" });
    expect(await visitor.signedInEmail()).toBeNull();
  });
});
