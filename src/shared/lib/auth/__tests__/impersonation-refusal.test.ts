import { describe, expect, it, vi } from "vitest";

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
  impersonationRefusal,
  isImpersonationBlockedPath,
} from "../impersonation-block";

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
