import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { assertCreatedUserPasswordLength } from "../created-user-password";

const CREATE_USER = "/admin/create-user";

function refusalOf(input: {
  path: string;
  body: unknown;
  minLength: number;
}): unknown {
  try {
    assertCreatedUserPasswordLength(input);
  } catch (error) {
    return error;
  }
  return null;
}

const TOO_SHORT_FOR_14 = {
  name: "APIError",
  status: "BAD_REQUEST",
  statusCode: 400,
  body: {
    code: "PASSWORD_TOO_SHORT",
    message: "The password must have at least 14 characters",
  },
};

describe("assertCreatedUserPasswordLength on /admin/create-user", () => {
  it("refuses 13 characters when the minimum is 14", () => {
    expect(
      refusalOf({
        path: CREATE_USER,
        body: { password: "thirteen-char" },
        minLength: 14,
      }),
    ).toMatchObject(TOO_SHORT_FOR_14);
  });

  it("accepts 14 characters when the minimum is 14", () => {
    expect(
      refusalOf({
        path: CREATE_USER,
        body: { password: "fourteen-chars" },
        minLength: 14,
      }),
    ).toBeNull();
  });

  it("refuses an empty string as a given password", () => {
    expect(
      refusalOf({ path: CREATE_USER, body: { password: "" }, minLength: 14 }),
    ).toMatchObject(TOO_SHORT_FOR_14);
  });

  it("uses the given minimum and names it in the message", () => {
    expect(
      refusalOf({
        path: CREATE_USER,
        body: { password: "fourteen-chars" },
        minLength: 15,
      }),
    ).toMatchObject({
      status: "BAD_REQUEST",
      body: {
        code: "PASSWORD_TOO_SHORT",
        message: "The password must have at least 15 characters",
      },
    });
    expect(
      refusalOf({
        path: CREATE_USER,
        body: { password: "eight888" },
        minLength: 8,
      }),
    ).toBeNull();
  });

  it.each([
    ["a body without a password", { email: "ann@example.com" }],
    ["an undefined password", { password: undefined }],
    ["an undefined body", undefined],
    ["a null body", null],
    ["a password that is a number", { password: 123 }],
  ])("lets %s through", (_case, body) => {
    expect(refusalOf({ path: CREATE_USER, body, minLength: 14 })).toBeNull();
  });

  test.prop([fc.string({ maxLength: 13 })])(
    "refuses every password of 0 to 13 characters when the minimum is 14",
    (password) => {
      expect(
        refusalOf({ path: CREATE_USER, body: { password }, minLength: 14 }),
      ).toMatchObject(TOO_SHORT_FOR_14);
    },
  );

  test.prop([fc.string({ minLength: 14, maxLength: 128 })])(
    "accepts every password of 14 to 128 characters when the minimum is 14",
    (password) => {
      expect(
        refusalOf({ path: CREATE_USER, body: { password }, minLength: 14 }),
      ).toBeNull();
    },
  );
});

describe("assertCreatedUserPasswordLength on another path", () => {
  it.each(["/sign-up/email", "/admin/set-user-password"])(
    "leaves a password of one character on %s to better-auth",
    (path) => {
      expect(
        refusalOf({
          path,
          body: { password: "a", newPassword: "a" },
          minLength: 14,
        }),
      ).toBeNull();
    },
  );
});
