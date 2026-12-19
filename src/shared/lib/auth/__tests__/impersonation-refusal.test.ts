import { afterEach, describe, expect, it, vi } from "vitest";

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
}));

import { socialErrorMessage } from "@/features/auth/lib/social-error";
import {
  assertNotImpersonating,
  impersonationRefusal,
  isImpersonationBlockedPath,
} from "../impersonation-block";

const IMPERSONATED = { session: { impersonatedBy: "u-super" } };

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

afterEach(() => {
  mockEnv.APP_URL = "https://app.example.com";
});

describe("impersonationRefusal", () => {
  it.each([
    [
      "/callback/google",
      "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED&provider=google",
    ],
    [
      "/callback/stub",
      "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED&provider=stub",
    ],
    [
      "/callback/:id",
      "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED&provider=%3Aid",
    ],
  ])(
    "redirects a refused %s to the app sign-in page with IMPERSONATION_BLOCKED and the provider",
    (path, redirect) => {
      expect(impersonationRefusal(path)).toEqual({ redirect });
    },
  );

  it.each([
    "/link-social",
    "/sign-in/social",
    "/change-password",
    "/admin/list-users",
  ])("answers a refused %s with the JSON body", (path) => {
    expect(impersonationRefusal(path)).toEqual({
      json: {
        code: "IMPERSONATION_BLOCKED",
        message: "This action is not available while you act as another user",
      },
    });
  });
});

describe("the social paths in the impersonation block", () => {
  it.each([
    "/sign-in/social",
    "/callback/google",
    "/callback/stub",
    "/callback/:id",
  ])("blocks %s", (path) => {
    expect(isImpersonationBlockedPath(path, {})).toBe(true);
  });

  it.each(["/callback", "/sign-in/socials", "/sign-in/social/x"])(
    "does not block the near miss %s",
    (path) => {
      expect(isImpersonationBlockedPath(path, {})).toBe(false);
    },
  );
});

describe("impersonationRefusal with a trailing slash in APP_URL", () => {
  it("builds the sign-in address without a double slash", () => {
    mockEnv.APP_URL = "https://app.example.com/";

    expect(impersonationRefusal("/callback/google")).toEqual({
      redirect:
        "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED&provider=google",
    });
  });
});

describe("assertNotImpersonating with a redirect", () => {
  it("throws the redirect to the app sign-in page for a refused callback", async () => {
    const error = await rejection(
      assertNotImpersonating(
        "/callback/google",
        {},
        async () => IMPERSONATED,
        (url) => new Error(url),
      ),
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED&provider=google",
    );
  });

  it("answers a refused /sign-in/social with 403 IMPERSONATION_BLOCKED even when a redirect is offered", async () => {
    const error = await rejection(
      assertNotImpersonating(
        "/sign-in/social",
        {},
        async () => IMPERSONATED,
        (url) => new Error(url),
      ),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: {
        code: "IMPERSONATION_BLOCKED",
        message: "This action is not available while you act as another user",
      },
    });
  });
});

describe("impersonationRefusal names the provider of a refused callback", () => {
  it("redirects /callback/github with provider=github", () => {
    mockEnv.APP_URL = "http://localhost:3000";

    expect(impersonationRefusal("/callback/github")).toEqual({
      redirect:
        "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=github",
    });
  });

  it("redirects /callback/microsoft with provider=microsoft", () => {
    mockEnv.APP_URL = "http://localhost:3000";

    expect(impersonationRefusal("/callback/microsoft")).toEqual({
      redirect:
        "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=microsoft",
    });
  });

  it("encodes the provider id", () => {
    mockEnv.APP_URL = "http://localhost:3000";

    expect(impersonationRefusal("/callback/a b")).toEqual({
      redirect:
        "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=a%20b",
    });
  });

  it("encodes an ampersand so it cannot add a parameter", () => {
    mockEnv.APP_URL = "http://localhost:3000";

    expect(impersonationRefusal("/callback/x&error=other")).toEqual({
      redirect:
        "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=x%26error%3Dother",
    });
  });

  it("keeps the JSON body for /link-social", () => {
    mockEnv.APP_URL = "http://localhost:3000";

    expect(impersonationRefusal("/link-social")).toEqual({
      json: {
        code: "IMPERSONATION_BLOCKED",
        message: "This action is not available while you act as another user",
      },
    });
  });

  it("gives the sign-in page what it needs to name GitHub in the impersonation message", () => {
    mockEnv.APP_URL = "http://localhost:3000";
    const refusal = impersonationRefusal("/callback/github");
    const params = new URL(
      "redirect" in refusal ? refusal.redirect : "http://localhost:3000/",
    ).searchParams;

    expect(
      socialErrorMessage({
        error: params.get("error"),
        provider: params.get("provider"),
        providers: [{ id: "github", label: "GitHub" }],
      }),
    ).toEqual({
      key: "auth.error-social-impersonating",
      values: { provider: "GitHub" },
    });
  });
});
