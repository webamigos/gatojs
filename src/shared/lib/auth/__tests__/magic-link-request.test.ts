import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  magicLinkSignupName,
  withMagicLinkSignupName,
} from "../magic-link-request";

const FIRST_100 =
  "abcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghij";
const LOCAL_PART_120 = `${FIRST_100}klmnopqrstuvwxyz1234`;

describe("magicLinkSignupName", () => {
  it("is the local part of the address", () => {
    expect(magicLinkSignupName("jan.kowalski@example.com")).toBe(
      "jan.kowalski",
    );
  });

  it("cuts a 120-character local part to its first 100 characters", () => {
    expect(magicLinkSignupName(`${LOCAL_PART_120}@example.com`)).toBe(
      FIRST_100,
    );
  });

  it("keeps a 100-character local part whole", () => {
    expect(magicLinkSignupName(`${FIRST_100}@example.com`)).toBe(FIRST_100);
  });

  test.prop([fc.emailAddress()])(
    "is a non-empty prefix of the address of at most 100 characters without the @",
    (email) => {
      const name = magicLinkSignupName(email);

      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(100);
      expect(name).not.toContain("@");
      expect(email.startsWith(name)).toBe(true);
    },
  );
});

describe("withMagicLinkSignupName", () => {
  it("answers null for a null body", () => {
    expect(withMagicLinkSignupName(null)).toBeNull();
  });

  it("answers null for an undefined body", () => {
    expect(withMagicLinkSignupName(undefined)).toBeNull();
  });

  it("answers null for an array body", () => {
    expect(withMagicLinkSignupName(["a"])).toBeNull();
  });

  it("answers null for an array that carries an email property", () => {
    expect(
      withMagicLinkSignupName(
        Object.assign(["a"], { email: "jan@example.com" }),
      ),
    ).toBeNull();
  });

  it("answers null for a body whose email is not a string", () => {
    expect(withMagicLinkSignupName({ email: 5, name: "Jan" })).toBeNull();
  });

  it("answers null for a body without an email", () => {
    expect(withMagicLinkSignupName({ name: "Jan" })).toBeNull();
  });

  it("answers null for a string body", () => {
    expect(withMagicLinkSignupName("jan@example.com")).toBeNull();
  });

  it("replaces the client's name with the local part and keeps the other fields", () => {
    expect(
      withMagicLinkSignupName({
        email: "jan.kowalski@example.com",
        name: "Admin",
        callbackURL: "/settings",
      }),
    ).toEqual({
      body: {
        email: "jan.kowalski@example.com",
        name: "jan.kowalski",
        callbackURL: "/settings",
      },
    });
  });
});
