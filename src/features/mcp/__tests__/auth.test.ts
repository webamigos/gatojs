import { runWithRequestState } from "@better-auth/core/context";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.APP_URL = "http://localhost:3000";
});
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/auth", () => import("./memory-auth-fixture"));
vi.mock("@/shared/lib/prisma", async () => {
  const { flowPrisma } = await import("./connect-flow-fixture");
  return { prisma: flowPrisma };
});

import { discoveryDocument, discoveryPreflight } from "../services/discovery";
import {
  ALFA_ID,
  flow,
  membershipIn,
  resetFlow,
  SESSION_ID,
  USER_ID,
} from "./connect-flow-fixture";
import { auth } from "./memory-auth-fixture";

interface ProviderOptions {
  rateLimit: unknown;
  postLogin: {
    shouldRedirect(signedIn: unknown): Promise<unknown>;
    consentReferenceId(signedIn: unknown): Promise<unknown>;
  };
  customAccessTokenClaims(token: unknown): Promise<unknown>;
}

const SIGNED_IN = {
  user: { id: USER_ID },
  session: { id: SESSION_ID },
  isContinuation: false,
};

const plugins: readonly { id: string; options?: unknown }[] =
  auth.options.plugins;
const provider = plugins.find(({ id }) => id === "oauth-provider")
  ?.options as ProviderOptions;

beforeEach(() => {
  resetFlow();
});

describe("the authorization server", () => {
  it("allows 120 token requests and 30 registrations in a minute", () => {
    expect(provider.rateLimit).toEqual({
      token: { window: 60, max: 120 },
      register: { window: 60, max: 30 },
    });
  });

  it("asks a person without an organization to pick one", async () => {
    flow.memberships = [];

    expect(
      await runWithRequestState(new WeakMap(), () =>
        provider.postLogin.shouldRedirect(SIGNED_IN),
      ),
    ).toBe(true);
  });

  it("looks up no real consent when nobody picked an organization", async () => {
    expect(
      await runWithRequestState(new WeakMap(), () =>
        provider.postLogin.consentReferenceId(SIGNED_IN),
      ),
    ).toMatch(/^refused:/);
  });

  it("puts the organization in a token only for a member", async () => {
    expect(
      await provider.customAccessTokenClaims({
        user: { id: USER_ID },
        referenceId: ALFA_ID,
      }),
    ).toEqual({ org_id: ALFA_ID });

    flow.memberships = [membershipIn(ALFA_ID, { banned: true })];
    await expect(
      provider.customAccessTokenClaims({
        user: { id: USER_ID },
        referenceId: ALFA_ID,
      }),
    ).rejects.toMatchObject({ body: { error: "invalid_grant" } });
  });

  it("does not hand a token to a browser that reads its session", async () => {
    const { headers } = await auth.api.signUpEmail({
      body: {
        name: "Anna",
        email: "anna@example.com",
        password: "Password-123",
      },
      returnHeaders: true,
    });
    const cookie = headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .join("; ");

    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { cookie },
      }),
    );

    expect(await response.json()).toMatchObject({
      user: { email: "anna@example.com" },
    });
    expect(response.headers.has("set-auth-jwt")).toBe(false);
  });
});

describe("the discovery documents", () => {
  const DOCUMENTS = [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/api/mcp",
    "/.well-known/oauth-authorization-server/api/auth",
  ];

  function askFor(path: string): Request {
    return new Request(`http://localhost:3000${path}`);
  }

  it.each(DOCUMENTS)("%s is readable by a page of any site", async (path) => {
    const document = await discoveryDocument(askFor(path));
    const preflight = discoveryPreflight(askFor(path));

    expect(document.status).toBe(200);
    expect(document.headers.get("access-control-allow-origin")).toBe("*");
    expect(await document.text()).toContain("http://localhost:3000/api/auth");
    expect(preflight.status).toBe(204);
    expect(Object.fromEntries(preflight.headers)).toEqual({
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, HEAD, OPTIONS",
      "access-control-allow-headers": "*",
    });
  });

  it.each([
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-protected-resource/other",
    "/",
  ])("%s has none, and a page of any site may read that", async (path) => {
    for (const answer of [
      await discoveryDocument(askFor(path)),
      discoveryPreflight(askFor(path)),
    ]) {
      expect(answer.status).toBe(404);
      expect(Object.fromEntries(answer.headers)).toEqual({
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
      });
    }
  });
});
