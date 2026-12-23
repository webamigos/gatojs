import { APIError } from "better-auth/api";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { twoFactorChangeOf } from "../two-factor-change";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const NEW_SESSION = { userId: USER_ID, token: "new-session-token" };
const WITHOUT_FACTOR = { id: USER_ID, twoFactorEnabled: false };
const WITH_FACTOR = { id: USER_ID, twoFactorEnabled: true };
const SESSION_ANSWER = { token: "new-session-token", user: { id: USER_ID } };
const REFUSED = new APIError("UNAUTHORIZED", { code: "INVALID_CODE" });

describe("the first code of an enrolment", () => {
  it.each([
    ["false", { id: USER_ID, twoFactorEnabled: false }],
    ["null", { id: USER_ID, twoFactorEnabled: null }],
    ["missing", { id: USER_ID }],
  ])("is enabled when the stored flag was %s", (_flag, sessionUser) => {
    expect(
      twoFactorChangeOf({
        path: "/two-factor/verify-totp",
        returned: SESSION_ANSWER,
        sessionUser,
        newSession: NEW_SESSION,
      }),
    ).toBe("enabled");
  });

  it("that gave no new session is no change", () => {
    expect(
      twoFactorChangeOf({
        path: "/two-factor/verify-totp",
        returned: SESSION_ANSWER,
        sessionUser: WITHOUT_FACTOR,
        newSession: null,
      }),
    ).toBeNull();
  });

  it("that ended with an error is no change, even with a new session", () => {
    expect(
      twoFactorChangeOf({
        path: "/two-factor/verify-totp",
        returned: REFUSED,
        sessionUser: WITHOUT_FACTOR,
        newSession: NEW_SESSION,
      }),
    ).toBeNull();
  });
});

describe("an app code at sign-in", () => {
  it.each([
    ["nobody was signed in", null],
    ["the factor was already on", WITH_FACTOR],
  ])("is no change when %s", (_case, sessionUser) => {
    expect(
      twoFactorChangeOf({
        path: "/two-factor/verify-totp",
        returned: SESSION_ANSWER,
        sessionUser,
        newSession: NEW_SESSION,
      }),
    ).toBeNull();
  });
});

describe("turning the factor off and new backup codes", () => {
  it.each([
    ["/two-factor/disable", { status: true }, "disabled"],
    [
      "/two-factor/generate-backup-codes",
      { status: true, backupCodes: ["aB3dE-fG7hJ"] },
      "backup-codes-regenerated",
    ],
  ])("%s with status true is %s", (path, returned, change) => {
    expect(
      twoFactorChangeOf({
        path,
        returned,
        sessionUser: WITH_FACTOR,
        newSession: null,
      }),
    ).toBe(change);
  });

  it("the replaced session of /two-factor/disable does not hide the change", () => {
    expect(
      twoFactorChangeOf({
        path: "/two-factor/disable",
        returned: { status: true },
        sessionUser: WITH_FACTOR,
        newSession: NEW_SESSION,
      }),
    ).toBe("disabled");
  });

  it.each([
    ["off", WITHOUT_FACTOR],
    ["null", { id: USER_ID, twoFactorEnabled: null }],
    ["missing", { id: USER_ID }],
    ["unknown, without a session user", null],
  ])(
    "/two-factor/disable is no change when the factor was %s",
    (_flag, sessionUser) => {
      expect(
        twoFactorChangeOf({
          path: "/two-factor/disable",
          returned: { status: true },
          sessionUser,
          newSession: NEW_SESSION,
        }),
      ).toBeNull();
    },
  );

  it.each(["/two-factor/disable", "/two-factor/generate-backup-codes"])(
    "%s without status true is no change",
    (path) => {
      const changes = [
        { status: false },
        { status: "true" },
        {},
        null,
        undefined,
        REFUSED,
      ].map((returned) =>
        twoFactorChangeOf({
          path,
          returned,
          sessionUser: WITH_FACTOR,
          newSession: NEW_SESSION,
        }),
      );

      expect(changes).toEqual([null, null, null, null, null, null]);
    },
  );
});

describe("a backup code", () => {
  it("that signed someone in is backup-code-used", () => {
    expect(
      twoFactorChangeOf({
        path: "/two-factor/verify-backup-code",
        returned: SESSION_ANSWER,
        sessionUser: null,
        newSession: NEW_SESSION,
      }),
    ).toBe("backup-code-used");
  });

  it.each([
    ["without a new session", SESSION_ANSWER, null],
    ["that was refused", REFUSED, null],
    ["that ended with an error after a session", REFUSED, NEW_SESSION],
  ])("%s is no change", (_case, returned, newSession) => {
    expect(
      twoFactorChangeOf({
        path: "/two-factor/verify-backup-code",
        returned,
        sessionUser: null,
        newSession,
      }),
    ).toBeNull();
  });
});

describe("every other path", () => {
  it.each([
    "/two-factor/enable",
    "/sign-in/email",
    "/change-password",
    "/magic-link/verify",
    "/two-factor/disable/",
    "/two-factor",
    "",
  ])("%j is no change", (path) => {
    expect(
      twoFactorChangeOf({
        path,
        returned: { status: true },
        sessionUser: WITHOUT_FACTOR,
        newSession: NEW_SESSION,
      }),
    ).toBeNull();
  });

  test.prop([
    fc
      .string()
      .filter(
        (path) =>
          ![
            "/two-factor/verify-totp",
            "/two-factor/disable",
            "/two-factor/generate-backup-codes",
            "/two-factor/verify-backup-code",
          ].includes(path),
      ),
  ])("an unknown path is no change", (path) => {
    expect(
      twoFactorChangeOf({
        path,
        returned: { status: true },
        sessionUser: WITHOUT_FACTOR,
        newSession: NEW_SESSION,
      }),
    ).toBeNull();
  });
});
