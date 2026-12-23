import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GenericEndpointContext } from "better-auth";
import { APIError } from "better-auth/api";

const { mockPrisma, mockEnv, oauthState } = vi.hoisted(() => ({
  mockPrisma: {
    invitation: { findMany: vi.fn(), findFirst: vi.fn() },
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    APP_URL: "http://localhost:3000",
  },
  oauthState: { current: null as Record<string, unknown> | null },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleCommandHooks: [],
  signupFieldDefinitions: [],
  signupHandlers: [],
}));
vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  getOAuthState: async () => oauthState.current,
}));

import { refuseUnverifiedSocialSignup } from "../unverified-social-signup";

const INV_A = "11111111-1111-4111-8111-111111111111";
const LINK_A =
  "11111111-1111-4111-8111-111111111111_QZoT4hR2QF4B7DXUDQe2eP5xbN3dxHbZNoOnwWw26-U";
const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const EMAIL_NOT_VERIFIED = {
  error: "email_not_verified",
  errorDescription: "The provider has not verified this email address",
};

type Validation = Parameters<typeof refuseUnverifiedSocialSignup>[0];

function validation(input: {
  emailVerified: boolean;
  action?: string;
  method?: string;
}): Validation {
  return {
    user: {
      email: "new@example.com",
      name: "Nowy",
      emailVerified: input.emailVerified,
    },
    source: {
      action: input.action ?? "create-user",
      method: input.method ?? "oauth",
      providerId: "stub",
    },
  } as unknown as Validation;
}

function callbackContext(): GenericEndpointContext {
  return {
    path: "/callback/stub",
    body: {},
  } as unknown as GenericEndpointContext;
}

const PENDING_INVITATION = {
  id: INV_A,
  organizationId: ORG_A,
  email: "new@example.com",
  role: "member",
  status: "pending",
  expiresAt: new Date("2099-01-01T00:00:00.000Z"),
  createdAt: new Date("2026-12-10T00:00:00.000Z"),
  inviterId: "owner-1",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockEnv.AUTH_PUBLIC_SIGNUP = false;
  oauthState.current = null;
  mockPrisma.invitation.findMany.mockResolvedValue([]);
  mockPrisma.invitation.findFirst.mockResolvedValue(null);
});

describe("refuseUnverifiedSocialSignup", () => {
  it("refuses an unverified provider email even with a matching link value as server-side hint", async () => {
    oauthState.current = { serverContext: { invitationId: LINK_A } };
    mockPrisma.invitation.findMany.mockResolvedValue([PENDING_INVITATION]);
    mockPrisma.invitation.findFirst.mockResolvedValue(PENDING_INVITATION);

    expect(
      await refuseUnverifiedSocialSignup(
        validation({ emailVerified: false }),
        callbackContext(),
      ),
    ).toEqual(EMAIL_NOT_VERIFIED);
  });

  it("refuses an unverified provider email with a matching hint on a public sign-up too", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = true;
    oauthState.current = { serverContext: { invitationId: LINK_A } };
    mockPrisma.invitation.findMany.mockResolvedValue([PENDING_INVITATION]);
    mockPrisma.invitation.findFirst.mockResolvedValue(PENDING_INVITATION);

    expect(
      await refuseUnverifiedSocialSignup(
        validation({ emailVerified: false }),
        callbackContext(),
      ),
    ).toEqual(EMAIL_NOT_VERIFIED);
  });

  it("needs the link value as the hint on an invite-only app, else SIGNUP_DISABLED", async () => {
    oauthState.current = { serverContext: { invitationId: INV_A } };
    mockPrisma.invitation.findMany.mockResolvedValue([PENDING_INVITATION]);
    mockPrisma.invitation.findFirst.mockResolvedValue(PENDING_INVITATION);

    expect(
      await refuseUnverifiedSocialSignup(
        validation({ emailVerified: false }),
        callbackContext(),
      ),
    ).toEqual({
      error: "SIGNUP_DISABLED",
      errorDescription: "Sign-up is disabled",
    });
  });

  it("refuses an unverified provider email without an invitation hint on a public sign-up", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = true;

    expect(
      await refuseUnverifiedSocialSignup(
        validation({ emailVerified: false }),
        callbackContext(),
      ),
    ).toEqual(EMAIL_NOT_VERIFIED);
  });

  it("lets a verified provider email through", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = true;

    expect(
      await refuseUnverifiedSocialSignup(
        validation({ emailVerified: true }),
        callbackContext(),
      ),
    ).toBeUndefined();
  });

  it.each(["link-account", "sign-in", "update-user"])(
    "lets an unverified email through for the %s action",
    async (action) => {
      expect(
        await refuseUnverifiedSocialSignup(
          validation({ emailVerified: false, action }),
          callbackContext(),
        ),
      ).toBeUndefined();
    },
  );

  it("answers the gate's SIGNUP_DISABLED, not email_not_verified, when invite-only sign-up has no invitation", async () => {
    const refusal = await refuseUnverifiedSocialSignup(
      validation({ emailVerified: false }),
      callbackContext(),
    );

    expect(refusal).toMatchObject({ error: "SIGNUP_DISABLED" });
  });

  it("returns the gate's coded refusal with its message as the description", async () => {
    expect(
      await refuseUnverifiedSocialSignup(
        validation({ emailVerified: false }),
        callbackContext(),
      ),
    ).toEqual({
      error: "SIGNUP_DISABLED",
      errorDescription: "Sign-up is disabled",
    });
  });

  it("rethrows a plain error from the gate's invitation lookup instead of refusing", async () => {
    const failure = new Error("database down");
    mockPrisma.invitation.findMany.mockRejectedValue(failure);

    const outcome = refuseUnverifiedSocialSignup(
      validation({ emailVerified: false }),
      callbackContext(),
    );

    await expect(outcome).rejects.toBe(failure);
    await expect(outcome).rejects.toThrow("database down");
  });

  it("rethrows an APIError without a code from the gate instead of refusing", async () => {
    const failure = new APIError("BAD_REQUEST", { message: "no code" });
    mockPrisma.invitation.findMany.mockRejectedValue(failure);

    const outcome = refuseUnverifiedSocialSignup(
      validation({ emailVerified: false }),
      callbackContext(),
    );

    await expect(outcome).rejects.toBe(failure);
    await expect(outcome).rejects.toThrow("no code");
  });
});
