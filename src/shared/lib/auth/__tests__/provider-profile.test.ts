import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { normalizeProviderProfile } from "../provider-profile";

const EMAIL = "ada@example.com";
const IMAGE = "https://img.example.com/a.png";
const CONTROL_CHARACTER = /\p{Cc}/u;

describe("normalizeProviderProfile name", () => {
  it("trims the name and strips control characters", () => {
    expect(
      normalizeProviderProfile({
        name: "  Ada\u0007 Lovelace ",
        email: EMAIL,
        image: IMAGE,
      }),
    ).toEqual({ name: "Ada Lovelace", image: IMAGE });
  });

  it("strips a control character inside a word", () => {
    expect(
      normalizeProviderProfile({ name: "Ad\u0000a", email: EMAIL, image: null })
        .name,
    ).toBe("Ada");
  });

  it("cuts a 300-character name to its first 100 characters", () => {
    const name = `${"a".repeat(100)}${"b".repeat(200)}`;

    expect(
      normalizeProviderProfile({ name, email: EMAIL, image: null }).name,
    ).toBe(
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
  });

  it("keeps a name of exactly 100 characters", () => {
    const name = "c".repeat(100);

    expect(
      normalizeProviderProfile({ name, email: EMAIL, image: null }).name,
    ).toHaveLength(100);
  });

  it.each([
    ["an empty name", ""],
    ["a name of spaces", "   "],
    ["a name made only of control characters and spaces", " \u0000\t\u0007 "],
    ["a missing name", undefined],
    ["a null name", null],
  ])("falls back to the email local part for %s", (_label, name) => {
    expect(
      normalizeProviderProfile({ name, email: EMAIL, image: null }),
    ).toEqual({ name: "ada", image: null });
  });
});

describe("normalizeProviderProfile image", () => {
  it("keeps an https image", () => {
    expect(
      normalizeProviderProfile({ name: "Ada", email: EMAIL, image: IMAGE })
        .image,
    ).toBe(IMAGE);
  });

  it.each([
    ["an http address", "http://img.example.com/a.png"],
    ["an address with user info", "https://u:p@img.example.com/a.png"],
    ["an address with a user name only", "https://u@img.example.com/a.png"],
    ["a javascript address", "javascript:alert(1)"],
    ["a data address", "data:image/png;base64,AAAA"],
    ["a relative path", "/a.png"],
    ["an empty string", ""],
    ["a number", 42],
    ["null", null],
    ["undefined", undefined],
  ])("drops %s to null", (_label, image) => {
    expect(
      normalizeProviderProfile({ name: "Ada", email: EMAIL, image }).image,
    ).toBeNull();
  });

  it("drops a 2049-character https address to null", () => {
    const image = `https://img.example.com/${"a".repeat(2049 - 24)}`;
    expect(image).toHaveLength(2049);

    expect(
      normalizeProviderProfile({ name: "Ada", email: EMAIL, image }).image,
    ).toBeNull();
  });

  it("keeps a 2048-character https address", () => {
    const image = `https://img.example.com/${"a".repeat(2048 - 24)}`;
    expect(image).toHaveLength(2048);

    expect(
      normalizeProviderProfile({ name: "Ada", email: EMAIL, image }).image,
    ).toBe(image);
  });

  it("returns only name and image, never other profile fields", () => {
    const result = normalizeProviderProfile({
      name: "Ada",
      email: EMAIL,
      image: IMAGE,
    });

    expect(Object.keys(result).sort()).toEqual(["image", "name"]);
  });
});

describe("normalizeProviderProfile invariants", () => {
  test.prop([fc.string({ unit: "binary", maxLength: 400 }), fc.emailAddress()])(
    "any name becomes 1 to 100 UTF-16 units without control characters or outer spaces",
    (name, email) => {
      const result = normalizeProviderProfile({ name, email, image: null });

      expect(result.name.length).toBeGreaterThanOrEqual(1);
      expect(result.name.length).toBeLessThanOrEqual(100);
      expect(CONTROL_CHARACTER.test(result.name)).toBe(false);
      expect(result.name.trimStart()).toBe(result.name);
    },
  );

  test.prop([fc.anything(), fc.emailAddress()])(
    "any image becomes null or an https address of at most 2048 characters without user info",
    (image, email) => {
      const result = normalizeProviderProfile({ name: "Ada", email, image });

      if (result.image !== null) {
        expect(result.image).toBe(image);
        expect(result.image.length).toBeLessThanOrEqual(2048);
        const url = new URL(result.image);
        expect(url.protocol).toBe("https:");
        expect(url.username).toBe("");
        expect(url.password).toBe("");
      }
    },
  );

  test.prop([fc.string({ unit: "binary" })])(
    "an http address is never kept",
    (path) => {
      expect(
        normalizeProviderProfile({
          name: "Ada",
          email: EMAIL,
          image: `http://img.example.com/${path}`,
        }).image,
      ).toBeNull();
    },
  );

  test.prop([fc.webUrl({ validSchemes: ["https"] })])(
    "an https address without user info of at most 2048 characters is kept unchanged",
    (image) => {
      fc.pre(image.length <= 2048);

      expect(
        normalizeProviderProfile({ name: "Ada", email: EMAIL, image }).image,
      ).toBe(image);
    },
  );
});
