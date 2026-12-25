import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import {
  authorizePath,
  clearOauthTables,
  codeOf,
  nextAddress,
  ORIGIN,
  PASSWORD,
  registeredClientId,
  rowsOf,
  signedQueryFor,
  storeConsent,
  storedCodes,
  tokensFor,
} from "./oauth-flow-fixture";

const ANNA = "anna@example.com";
const SESSION_COOKIE = "better-auth.session_token";
const SESSION_CACHE_COOKIE = "better-auth.session_data=";

let annaId: string;
let clientId: string;
let browser: AuthBrowser;

async function impersonatedBrowser(): Promise<AuthBrowser> {
  const admin = await createUser({
    email: "root@example.com",
    role: "superadmin",
  });
  const token = "impersonated-session-token";
  await prisma.session.create({
    data: {
      userId: annaId,
      token,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      impersonatedBy: admin.id,
    },
  });
  const cookie = await serializeSignedCookie(
    SESSION_COOKIE,
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  const impersonated = openAuthBrowser(auth.handler);
  impersonated.setCookie(
    SESSION_COOKIE,
    cookie.split(";")[0]?.slice(SESSION_COOKIE.length + 1) ?? "",
  );
  expect(await impersonated.signedInEmail()).toBe(ANNA);
  return impersonated;
}

async function cookiesWithTheSessionCache(): Promise<string> {
  let cookies = "";
  const visitor = openAuthBrowser((request) => {
    cookies = request.headers.get("cookie") ?? "";
    return auth.handler(request);
  });
  await visitor.post("/sign-in/email", { email: ANNA, password: PASSWORD });
  await visitor.get("/get-session");
  expect(cookies).toContain(SESSION_CACHE_COOKIE);
  return cookies;
}

function authorizeWithTheParametersInTheBody(
  cookies: string,
): Promise<Response> {
  const [path, parameters = ""] = authorizePath(clientId).split("?");
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}?disableCookieCache=1`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: cookies,
        origin: ORIGIN,
      },
      body: parameters,
    }),
  );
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
  const { id: organizationId } = await createOrganization({
    name: "Alfa",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: annaId, role: "owner" }],
  });
  clientId = await registeredClientId();
  await storeConsent({ clientId, userId: annaId, organizationId });
  browser = openAuthBrowser(auth.handler);
  await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a suspended user whose session is still open", () => {
  it("gives a code to the same session before the suspension", async () => {
    expect(
      await codeOf(await browser.get(authorizePath(clientId))),
    ).not.toBeNull();
  });

  it.each([
    ["without an end", null],
    ["until 2999", new Date("2999-01-01T00:00:00.000Z")],
  ])("gets no code while suspended %s", async (_label, banExpires) => {
    await prisma.user.update({
      where: { id: annaId },
      data: { banned: true, banExpires },
    });

    const response = await browser.get(authorizePath(clientId));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "BANNED_USER" });
    expect(await storedCodes()).toBe(0);
  });

  it.each([
    ["/oauth2/consent", { accept: true }],
    ["/oauth2/continue", { postLogin: true }],
  ])("gets no code through %s either", async (path, body) => {
    const oauthQuery = await signedQueryFor(
      openAuthBrowser(auth.handler),
      clientId,
    );
    await prisma.user.update({
      where: { id: annaId },
      data: { banned: true },
    });

    const response = await browser.post(path, {
      ...body,
      oauth_query: oauthQuery,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "BANNED_USER" });
    expect(await storedCodes()).toBe(0);
  });

  it("gives a code to the parameters in a form body before the suspension", async () => {
    const response = await authorizeWithTheParametersInTheBody(
      await cookiesWithTheSessionCache(),
    );

    expect(await codeOf(response)).not.toBeNull();
    expect(await storedCodes()).toBe(1);
  });

  it("gets no code from the session cache when the address turns the cache off and the session is gone", async () => {
    const cookies = await cookiesWithTheSessionCache();
    await prisma.session.deleteMany({ where: { userId: annaId } });
    await prisma.user.update({
      where: { id: annaId },
      data: { banned: true },
    });

    const response = await authorizeWithTheParametersInTheBody(cookies);

    expect(await codeOf(response)).toBeNull();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "BANNED_USER" });
    expect(await storedCodes()).toBe(0);
  });

  it("gets a code again when the suspension has expired", async () => {
    await prisma.user.update({
      where: { id: annaId },
      data: {
        banned: true,
        banExpires: new Date("2020-01-01T00:00:00.000Z"),
      },
    });

    expect((await tokensFor(browser, clientId)).expires_in).toBe(900);
  });
});

describe("a session that acts as another user", () => {
  it.each([
    ["/oauth2/consent", { accept: true }],
    ["/oauth2/continue", { postLogin: true }],
    ["/oauth2/continue", { selected: true }],
  ])("is refused by %s", async (path, body) => {
    const oauthQuery = await signedQueryFor(
      openAuthBrowser(auth.handler),
      clientId,
    );
    expect(oauthQuery).toContain("sig=");
    const impersonated = await impersonatedBrowser();

    const response = await impersonated.post(path, {
      ...body,
      oauth_query: oauthQuery,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
      message: "This action is not available while you act as another user",
    });
    expect(await storedCodes()).toBe(0);
    expect(await rowsOf("oauthConsent")).toHaveLength(1);
  });

  it("gets no code from a consent the user gave earlier", async () => {
    const impersonated = await impersonatedBrowser();

    const response = await impersonated.get(authorizePath(clientId));

    expect(await codeOf(response)).toBeNull();
    expect((await nextAddress(response))?.origin).not.toBe(
      "https://client.example",
    );
    expect(await storedCodes()).toBe(0);
  });
});
