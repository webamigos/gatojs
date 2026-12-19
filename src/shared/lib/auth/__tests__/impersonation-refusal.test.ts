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
  it.each(["/callback/google", "/callback/stub", "/callback/:id"])(
    "redirects a refused %s to the app sign-in page with IMPERSONATION_BLOCKED",
    (path) => {
      expect(impersonationRefusal(path)).toEqual({
        redirect: "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED",
      });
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
      redirect: "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED",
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
      "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED",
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
