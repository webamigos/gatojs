import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { readUser } = vi.hoisted(() => ({
  readUser: vi.fn<(args: { where: { id: string } }) => Promise<unknown>>(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: readUser,
      findUniqueOrThrow: readUser,
      findFirst: readUser,
      findFirstOrThrow: readUser,
    },
  },
}));

import {
  assertSecondFactorPath,
  refusesSession,
  SECOND_FACTOR_SESSION_PATHS,
  startsNewVisit,
} from "../two-factor-session-guard";

const LISTED_PATHS = [
  "/sign-in/email",
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  "/change-password",
  "/admin/impersonate-user",
];

const REFUSED_PATHS = [
  "/magic-link/verify",
  "/callback/:id",
  "/callback/google",
  "/sign-in/social",
  "/sign-in/email-otp",
  "/sign-in/passkey",
  "/passkey/verify-authentication",
  "/two-factor/verify-otp",
  "/two-factor/enable",
  "/two-factor/disable",
  "/verify-email",
  "/sign-up/email",
  "/sign-in/username",
  "/sign-in/phone-number",
  "/phone-number/verify",
  "/sign-in/anonymous",
  "/one-tap/callback",
  "/siwe/verify",
  "/device/token",
  "/oauth2/callback/:id",
  "/oauth-proxy-callback",
  "/admin/stop-impersonating",
  "/reset-password",
  "/sign-in/email/",
  "/api/auth/sign-in/email",
  "sign-in/email",
  "/Sign-In/Email",
  " /sign-in/email",
  "/sign-in/email?x=1",
  "/",
  "",
  undefined,
];

const USER_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

beforeEach(() => {
  readUser.mockReset();
});

describe("the paths that may create a session for a user with the factor on", () => {
  it("are exactly five", () => {
    expect([...SECOND_FACTOR_SESSION_PATHS].sort()).toEqual([
      "/admin/impersonate-user",
      "/change-password",
      "/sign-in/email",
      "/two-factor/verify-backup-code",
      "/two-factor/verify-totp",
    ]);
  });

  it.each(LISTED_PATHS)("%s is let through", (path) => {
    expect(refusesSession({ twoFactorEnabled: true, path })).toBe(false);
  });

  it.each(REFUSED_PATHS)("%s is refused", (path) => {
    expect(refusesSession({ twoFactorEnabled: true, path })).toBe(true);
  });

  test.prop([fc.string().filter((path) => !LISTED_PATHS.includes(path))])(
    "any other path is refused",
    (path) => {
      expect(refusesSession({ twoFactorEnabled: true, path })).toBe(true);
    },
  );

  test.prop([
    fc.constantFrom(...LISTED_PATHS),
    fc.string({ minLength: 1, maxLength: 10 }),
  ])("a listed path with anything around it is refused", (path, extra) => {
    expect(
      refusesSession({ twoFactorEnabled: true, path: `${path}${extra}` }),
    ).toBe(true);
    expect(
      refusesSession({ twoFactorEnabled: true, path: `${extra}${path}` }),
    ).toBe(true);
  });
});

describe("a user without the factor", () => {
  it.each([
    [false, "/magic-link/verify"],
    [null, "/magic-link/verify"],
    [undefined, "/magic-link/verify"],
    [false, "/callback/:id"],
    [null, "/sign-in/email"],
    [undefined, undefined],
    [false, undefined],
    [null, ""],
  ])("with twoFactorEnabled %s is never refused on %s", (value, path) => {
    expect(refusesSession({ twoFactorEnabled: value, path })).toBe(false);
  });
});

describe("assertSecondFactorPath", () => {
  it.each(["/magic-link/verify", "/callback/:id", undefined])(
    "answers 403 SECOND_FACTOR_REQUIRED on %s when the factor is on",
    async (path) => {
      readUser.mockResolvedValue({ twoFactorEnabled: true });

      const error = await rejection(
        assertSecondFactorPath({ settingOn: true, path, userId: USER_ID }),
      );

      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: {
          code: "SECOND_FACTOR_REQUIRED",
          message: "Sign in with your password and a code",
        },
      });
    },
  );

  it("asks the database about the user of the new session", async () => {
    readUser.mockImplementation(async ({ where }) => ({
      twoFactorEnabled: where.id === USER_ID,
    }));

    expect(
      await rejection(
        assertSecondFactorPath({
          settingOn: true,
          path: "/magic-link/verify",
          userId: USER_ID,
        }),
      ),
    ).toMatchObject({ body: { code: "SECOND_FACTOR_REQUIRED" } });
    await expect(
      assertSecondFactorPath({
        settingOn: true,
        path: "/magic-link/verify",
        userId: "0d7c0c1f-6f0e-4c07-8a35-1f1a2b3c4d5e",
      }),
    ).resolves.toBeUndefined();
  });

  it.each(LISTED_PATHS)("lets %s through with the factor on", async (path) => {
    readUser.mockResolvedValue({ twoFactorEnabled: true });

    await expect(
      assertSecondFactorPath({ settingOn: true, path, userId: USER_ID }),
    ).resolves.toBeUndefined();
  });

  it.each([false, null])(
    "lets a user with twoFactorEnabled %s through on any path",
    async (twoFactorEnabled) => {
      readUser.mockResolvedValue({ twoFactorEnabled });

      await expect(
        assertSecondFactorPath({
          settingOn: true,
          path: undefined,
          userId: USER_ID,
        }),
      ).resolves.toBeUndefined();
    },
  );

  it("fails when the database cannot answer", async () => {
    readUser.mockRejectedValue(new Error("database down"));

    await expect(
      assertSecondFactorPath({
        settingOn: true,
        path: "/magic-link/verify",
        userId: USER_ID,
      }),
    ).rejects.toThrow("database down");
  });

  it("with the setting off lets a stored factor through and needs no database", async () => {
    readUser.mockRejectedValue(new Error("database down"));

    await expect(
      assertSecondFactorPath({
        settingOn: false,
        path: "/magic-link/verify",
        userId: USER_ID,
      }),
    ).resolves.toBeUndefined();
  });
});

describe("startsNewVisit", () => {
  it.each([
    ["/sign-in/email", true, false, false],
    ["/sign-in/email", false, false, true],
    ["/two-factor/verify-totp", true, false, true],
    ["/two-factor/verify-backup-code", true, false, true],
    ["/two-factor/verify-totp", true, true, false],
    ["/two-factor/verify-totp", false, true, false],
    ["/two-factor/disable", false, true, false],
    ["/sign-in/email", false, true, false],
    ["/magic-link/verify", false, false, true],
    ["/callback/:id", false, false, true],
    ["/change-password", true, false, true],
    ["/change-password", false, false, true],
    [undefined, false, false, true],
  ])(
    "on %s with the factor %s and a replaced session %s is %s",
    (path, twoFactorEnabled, replacesSession, expected) => {
      expect(startsNewVisit({ path, twoFactorEnabled, replacesSession })).toBe(
        expected,
      );
    },
  );
});
