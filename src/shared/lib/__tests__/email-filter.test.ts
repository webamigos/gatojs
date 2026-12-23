import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { sameEmail } from "../email-filter";

describe("sameEmail", () => {
  it.each([
    ["an underscore", "ann_@example.com", "ann\\_@example.com"],
    ["a percent sign", "ann%@example.com", "ann\\%@example.com"],
    ["a backslash", "ann\\@example.com", "ann\\\\@example.com"],
    [
      "every occurrence",
      "_a__b%%@example.com",
      "\\_a\\_\\_b\\%\\%@example.com",
    ],
    [
      "a backslash before an underscore",
      "ann\\_@example.com",
      "ann\\\\\\_@example.com",
    ],
    ["only a percent sign", "%", "\\%"],
  ])("matches %s literally", (_label, email, equals) => {
    expect(sameEmail(email)).toEqual({ equals, mode: "insensitive" });
  });

  it.each([
    "anna@example.com",
    "Anna.Nowak+work@Example.com",
    "o'brien-1@sub.example.com",
  ])("leaves the ordinary address %s as it is", (email) => {
    expect(sameEmail(email)).toEqual({ equals: email, mode: "insensitive" });
  });

  test.prop([fc.stringMatching(/^[A-Za-z0-9.+'@-]*$/)])(
    "leaves every text without the three characters as it is",
    (email) => {
      expect(sameEmail(email)).toEqual({ equals: email, mode: "insensitive" });
    },
  );

  test.prop([fc.string({ unit: fc.constantFrom("a", "@", "_", "%", "\\") })])(
    "matches each of the three characters literally",
    (email) => {
      const { equals } = sameEmail(email);

      expect(equals).toMatch(/^(?:[a@]|\\[_%\\])*$/);
      expect(equals.replace(/\\([_%\\])/g, "$1")).toBe(email);
    },
  );
});
