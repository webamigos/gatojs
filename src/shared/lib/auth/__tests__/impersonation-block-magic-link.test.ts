import { describe, expect, it, vi } from "vitest";

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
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

const IMPERSONATED = { session: { impersonatedBy: "u-admin" } };
const OWN = { session: { impersonatedBy: null } };

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

describe("the magic link paths in the impersonation block", () => {
  it.each(["/sign-in/magic-link", "/magic-link/verify"])(
    "blocks %s",
    (path) => {
      expect(isImpersonationBlockedPath(path, {})).toBe(true);
    },
  );

  it.each(["/magic-link", "/magic-link/verifyx", "/sign-in/magic-links"])(
    "does not block the near miss %s",
    (path) => {
      expect(isImpersonationBlockedPath(path, {})).toBe(false);
    },
  );
});

describe("impersonationRefusal for magic link", () => {
  it("redirects a refused verify to the sign-in page with the magic-link marker", () => {
    expect(impersonationRefusal("/magic-link/verify")).toEqual({
      redirect:
        "http://localhost:3000/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED",
    });
  });

  it("answers a refused link request with the JSON body", () => {
    expect(impersonationRefusal("/sign-in/magic-link")).toEqual({
      json: {
        code: "IMPERSONATION_BLOCKED",
        message: "This action is not available while you act as another user",
      },
    });
  });
});

describe("assertNotImpersonating on magic link paths", () => {
  it("throws the redirect for a verify during impersonation", async () => {
    const error = await rejection(
      assertNotImpersonating(
        "/magic-link/verify",
        {},
        async () => IMPERSONATED,
        (url) => new Error(url),
      ),
    );

    expect(error).toEqual(
      new Error(
        "http://localhost:3000/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED",
      ),
    );
  });

  it("answers a link request during impersonation with 403 IMPERSONATION_BLOCKED", async () => {
    const error = await rejection(
      assertNotImpersonating(
        "/sign-in/magic-link",
        { email: "known@example.com" },
        async () => IMPERSONATED,
        (url) => new Error(url),
      ),
    );

    expect(error).toMatchObject({
      statusCode: 403,
      body: {
        code: "IMPERSONATION_BLOCKED",
        message: "This action is not available while you act as another user",
      },
    });
  });

  it.each(["/sign-in/magic-link", "/magic-link/verify"])(
    "lets %s through in an ordinary session",
    async (path) => {
      expect(
        await rejection(
          assertNotImpersonating(
            path,
            {},
            async () => OWN,
            (url) => new Error(url),
          ),
        ),
      ).toBeNull();
    },
  );
});
