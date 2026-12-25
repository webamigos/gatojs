import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: { mcp: { enabled: false } },
  },
}));

vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("@/i18n/routing", async () => {
  const { nextRouting } = await import("./routing-fixture");
  return nextRouting;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";

import { signedIn } from "./consent-world-fixture";
import { openConnectError, openConsent, openPicker } from "./page-fixture";
import { chooseWith } from "./server-request-fixture";

const ANNA = "anna@example.com";
const PASSWORD = "Password-123";

let browser: AuthBrowser;

beforeEach(async () => {
  await resetDatabase();
  await createPasswordUser({ email: ANNA, password: PASSWORD, factor: "none" });
  browser = openAuthBrowser(auth.handler);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that disabled the mcp module", () => {
  it("still signs in, also with an OAuth query in the body", async () => {
    const response = await browser.post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
      oauth_query: "client_id=client-1&sig=x",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ redirect: false });
    expect(await browser.signedInEmail()).toBe(ANNA);
  });

  it("answers 404 for every OAuth path, with a session", async () => {
    await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });

    const answers = await Promise.all([
      browser.get("/oauth2/authorize?client_id=client-1&response_type=code"),
      browser.post("/oauth2/consent", { accept: true }),
      browser.post("/oauth2/continue", { postLogin: true }),
      browser.post("/oauth2/token", { grant_type: "authorization_code" }),
      browser.post("/oauth2/register", {
        redirect_uris: ["https://client.example/cb"],
      }),
      browser.post("/oauth2/revoke", { token: "t" }),
      browser.post("/oauth2/introspect", { token: "t" }),
      browser.get("/oauth2/userinfo"),
      browser.get("/jwks"),
      browser.get("/token"),
      browser.get("/.well-known/oauth-authorization-server"),
      browser.get("/.well-known/openid-configuration"),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([
      404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 404,
    ]);
  });

  it("has neither the picker nor the consent page, and refuses a choice", async () => {
    const anna = await signedIn(ANNA);
    const query = "client_id=client-1&sig=x";

    await expect(openPicker(anna, query)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(openConsent(anna, query)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(
      await chooseWith(anna, {
        oauthQuery: query,
        organizationId: "0190a000-0000-4000-8000-000000000001",
      }),
    ).toMatchObject({ success: false, code: "mcp.connect-failed" });
  });

  it("has no page about a connection that could not be started", async () => {
    await expect(openConnectError("")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("gives better-auth none of the module's plugins", async () => {
    const context = await auth.$context;

    expect(context.hasPlugin("organization")).toBe(true);
    expect(context.hasPlugin("oauth-provider")).toBe(false);
    expect(context.hasPlugin("jwt")).toBe(false);
    expect(context.hasPlugin("gato-mcp-guard")).toBe(false);
  });
});
