import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  acceptedUserInputFields,
  passwordChangedPayload,
  writtenUserFields,
} from "../account-events";

const NO_EXTRA_FIELDS: ReadonlySet<string> = new Set();
const WITH_NICKNAME: ReadonlySet<string> = new Set(["nickname"]);

describe("acceptedUserInputFields", () => {
  it("accepts no fields for options without a user or plugins", () => {
    expect(acceptedUserInputFields({})).toEqual(new Set());
  });

  it("accepts no fields for a plugin whose schema has no user table", () => {
    expect(acceptedUserInputFields({ plugins: [{ schema: {} }] })).toEqual(
      new Set(),
    );
  });
});

describe("writtenUserFields", () => {
  it("lists name for a body with a name", () => {
    expect(writtenUserFields({ name: "Anna" }, NO_EXTRA_FIELDS)).toEqual([
      "name",
    ]);
  });

  it("lists image and name sorted, whatever the order in the body", () => {
    const image = "https://cdn.example.com/a.png";

    expect(writtenUserFields({ name: "Ann", image }, NO_EXTRA_FIELDS)).toEqual([
      "image",
      "name",
    ]);
    expect(writtenUserFields({ image, name: "Ann" }, NO_EXTRA_FIELDS)).toEqual([
      "image",
      "name",
    ]);
  });

  it("sorts accepted fields together with name and image", () => {
    expect(
      writtenUserFields(
        { nickname: "Annie", name: "Ann", bio: "x", image: null },
        new Set(["nickname", "bio"]),
      ),
    ).toEqual(["bio", "image", "name", "nickname"]);
  });

  it("lists image when the body clears it with null", () => {
    expect(writtenUserFields({ image: null }, NO_EXTRA_FIELDS)).toEqual([
      "image",
    ]);
  });

  it("lists an accepted field cleared with null or an empty string", () => {
    expect(writtenUserFields({ nickname: null }, WITH_NICKNAME)).toEqual([
      "nickname",
    ]);
    expect(writtenUserFields({ nickname: "" }, WITH_NICKNAME)).toEqual([
      "nickname",
    ]);
  });

  it("leaves out a key that is not an accepted field", () => {
    expect(writtenUserFields({ name: "Ann", foo: "x" }, WITH_NICKNAME)).toEqual(
      ["name"],
    );
  });

  it("leaves out an accepted field that the body does not carry", () => {
    expect(writtenUserFields({ name: "Ann" }, WITH_NICKNAME)).toEqual(["name"]);
  });

  it("leaves out name and image given as undefined, because better-auth does not write them", () => {
    expect(
      writtenUserFields(
        { name: undefined, image: "https://cdn.example.com/a.png" },
        NO_EXTRA_FIELDS,
      ),
    ).toEqual(["image"]);
    expect(
      writtenUserFields({ name: "Ann", image: undefined }, NO_EXTRA_FIELDS),
    ).toEqual(["name"]);
  });

  it("lists name and image once when the accepted fields contain them too", () => {
    expect(
      writtenUserFields(
        { name: "Ann", image: null },
        new Set(["name", "image"]),
      ),
    ).toEqual(["image", "name"]);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "name"],
    ["a number", 7],
    ["an array", ["name"]],
    ["an empty object", {}],
  ])("lists nothing for %s", (_label, body) => {
    expect(writtenUserFields(body, WITH_NICKNAME)).toEqual([]);
  });

  test.prop([
    fc.dictionary(
      fc.constantFrom("name", "image", "nickname", "bio", "foo", "banned"),
      fc.oneof(fc.string(), fc.constant(null)),
    ),
  ])(
    "returns body keys only, in strictly ascending order and never foo or banned",
    (body) => {
      const fields = writtenUserFields(body, new Set(["nickname", "bio"]));

      expect(fields.every((field) => Object.hasOwn(body, field))).toBe(true);
      expect(
        fields.every(
          (field, index) => index === 0 || (fields[index - 1] ?? "") < field,
        ),
      ).toBe(true);
      expect(fields).not.toContain("foo");
      expect(fields).not.toContain("banned");
    },
  );
});

describe("passwordChangedPayload", () => {
  it("reports revoked sessions for a change whose body asks for it", () => {
    expect(
      passwordChangedPayload({
        userId: "u-1",
        method: "change",
        body: {
          currentPassword: "old-pass-1",
          newPassword: "new-pass-123",
          revokeOtherSessions: true,
        },
      }),
    ).toEqual({ userId: "u-1", method: "change", otherSessionsRevoked: true });
  });

  it.each([
    ["false", { revokeOtherSessions: false }],
    ["the key missing", { newPassword: "new-pass-123" }],
    ["the string true", { revokeOtherSessions: "true" }],
    ["the number 1", { revokeOtherSessions: 1 }],
    ["a null body", null],
    ["no body", undefined],
  ])("reports kept sessions for a change with %s", (_label, body) => {
    expect(
      passwordChangedPayload({ userId: "u-1", method: "change", body }),
    ).toEqual({ userId: "u-1", method: "change", otherSessionsRevoked: false });
  });

  it.each([
    ["no body", undefined],
    ["the reset body", { newPassword: "new-pass-123", token: "token-1" }],
  ])(
    "reports revoked sessions for a reset with %s, because a reset always revokes them",
    (_label, body) => {
      expect(
        passwordChangedPayload({ userId: "u-1", method: "reset", body }),
      ).toEqual({ userId: "u-1", method: "reset", otherSessionsRevoked: true });
    },
  );
});
