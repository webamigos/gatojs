import { describe, expect, it } from "vitest";
import { assertPasswordPathAllowed, PASSWORD_PATHS } from "../password-switch";

const REQUEST = new Request("http://localhost:3000/api/auth/any", {
  method: "POST",
});

function refusalOf(input: {
  path: string;
  request: Request | undefined;
  passwordEnabled: boolean;
}): unknown {
  try {
    assertPasswordPathAllowed(input);
  } catch (error) {
    return error;
  }
  return null;
}

const REFUSED_PATHS = [
  "/sign-in/email",
  "/sign-up/email",
  "/request-password-reset",
  "/reset-password",
  "/change-password",
  "/set-password",
  "/send-verification-email",
  "/verify-password",
  "/reset-password/:token",
  "/reset-password/abc",
];

describe("PASSWORD_PATHS", () => {
  it("lists exactly the eight password paths", () => {
    expect([...PASSWORD_PATHS].sort()).toEqual([
      "/change-password",
      "/request-password-reset",
      "/reset-password",
      "/send-verification-email",
      "/set-password",
      "/sign-in/email",
      "/sign-up/email",
      "/verify-password",
    ]);
  });
});

describe("assertPasswordPathAllowed", () => {
  it.each(REFUSED_PATHS)(
    "refuses an HTTP call to %s with 403 PASSWORD_SIGN_IN_DISABLED when passwords are off",
    (path) => {
      expect(
        refusalOf({ path, request: REQUEST, passwordEnabled: false }),
      ).toMatchObject({
        name: "APIError",
        status: "FORBIDDEN",
        statusCode: 403,
        body: {
          code: "PASSWORD_SIGN_IN_DISABLED",
          message: "Password sign-in is turned off",
        },
      });
    },
  );

  it.each(REFUSED_PATHS)(
    "allows a server call without a request to %s when passwords are off",
    (path) => {
      expect(
        refusalOf({ path, request: undefined, passwordEnabled: false }),
      ).toBeNull();
    },
  );

  it.each(REFUSED_PATHS)(
    "allows an HTTP call to %s when passwords are on",
    (path) => {
      expect(
        refusalOf({ path, request: REQUEST, passwordEnabled: true }),
      ).toBeNull();
    },
  );

  it.each([
    "/sign-out",
    "/get-session",
    "/sign-in/magic-link",
    "/magic-link/verify",
    "/sign-in/social",
    "/verify-email",
    "/reset-password-x",
    "/verify-password-x",
    "/verify-password/abc",
    "/reset-passwords/abc",
    "/sign-in/email-otp",
    "/sign-in/email/extra",
    "/other/reset-password/abc",
    "/",
    "",
  ])("allows an HTTP call to %j when passwords are off", (path) => {
    expect(
      refusalOf({ path, request: REQUEST, passwordEnabled: false }),
    ).toBeNull();
  });
});
