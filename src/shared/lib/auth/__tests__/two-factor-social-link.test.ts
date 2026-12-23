import { beforeEach, describe, expect, it, vi } from "vitest";

const { oauthState, readUser } = vi.hoisted(() => ({
  oauthState: { current: null as unknown },
  readUser: vi.fn(),
}));

vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  getOAuthState: async () => oauthState.current,
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { user: { findUniqueOrThrow: readUser } },
}));

import { refuseLinkWithoutSecondFactor } from "../two-factor-social-link";

const USER_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const OTHER_USER_ID = "8c1f3b63-1a4d-4c9b-8b69-2a3a5e7a8b02";
const REFUSED = {
  error: "SECOND_FACTOR_REQUIRED",
  errorDescription: "Sign in with your password and a code",
};

function validate(
  input: { action?: string; userId?: string | null; settingOn?: boolean } = {},
) {
  const { action = "link-account", userId = USER_ID, settingOn = true } = input;
  return refuseLinkWithoutSecondFactor(settingOn)(
    {
      user: userId === null ? {} : { id: userId },
      source: { action, method: "oauth" },
    } as never,
    {} as never,
  );
}

beforeEach(() => {
  oauthState.current = null;
  readUser.mockReset().mockResolvedValue({ twoFactorEnabled: true });
});

describe("a provider account about to be linked to a user with the factor on", () => {
  it.each([
    ["without any OAuth state", null],
    ["by a sign-in that matches by email", { callbackURL: "/" }],
    ["by a link of another user", { link: { userId: OTHER_USER_ID } }],
  ])("%s is refused", async (_case, state) => {
    oauthState.current = state;

    expect(await validate()).toEqual(REFUSED);
  });

  it("by a link started from the user's own session is allowed", async () => {
    oauthState.current = { link: { userId: USER_ID } };

    expect(await validate()).toBeUndefined();
  });

  it("with the setting off is allowed", async () => {
    expect(await validate({ settingOn: false })).toBeUndefined();
  });
});

describe("what this rule leaves to others", () => {
  it.each(["sign-in", "create-user"])("the action %s", async (action) => {
    expect(await validate({ action })).toBeUndefined();
  });

  it("a user who is not stored yet", async () => {
    oauthState.current = { link: { userId: OTHER_USER_ID } };

    expect(await validate({ userId: null })).toBeUndefined();
    expect(readUser).not.toHaveBeenCalled();
  });

  it("a user without the factor", async () => {
    readUser.mockResolvedValue({ twoFactorEnabled: false });

    expect(await validate()).toBeUndefined();
  });
});
