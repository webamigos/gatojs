import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { normalizeProviderProfile } from "../provider-profile";
import { userNameSchema } from "../user-profile-rules";

const EMAIL = "ada@example.com";
const IMAGE = "https://img.example.com/a.png";
const CONTROL_CHARACTER = /\p{Cc}/u;
const FORBIDDEN_NAME_CHARACTER = /(?![\u200C\u200D])[\p{Cc}\p{Cf}]/u;

const nameCharacter = fc.oneof(
  fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
  fc.constantFrom(
    " ",
    "\t",
    "\u0007",
    "\u202E",
    "\u200B",
    "\u2066",
    "\u00AD",
    "\uFEFF",
    "\u200C",
    "\u200D",
    "a",
  ),
);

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

  it("drops the space left at the end by the cut to 100 characters", () => {
    expect(
      normalizeProviderProfile({
        name: `${"a".repeat(99)} b`,
        email: EMAIL,
        image: null,
      }).name,
    ).toBe(
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
  });

  it.each([
    ["a right-to-left override", "Ada\u202E Lovelace"],
    ["a left-to-right override", "Ada\u202D Lovelace"],
    ["a right-to-left isolate", "Ada\u2067 Lovelace\u2069"],
    ["a zero-width space", "Ada\u200B Lovelace"],
    ["a byte order mark", "\uFEFFAda Lovelace"],
    ["an Arabic letter mark", "Ada \u061CLovelace"],
    ["a soft hyphen", "Ada Love\u00ADlace"],
  ])("strips %s from the name", (_label, name) => {
    expect(
      normalizeProviderProfile({ name, email: EMAIL, image: null }).name,
    ).toBe("Ada Lovelace");
  });

  it("keeps a zero-width non-joiner inside a Persian name", () => {
    expect(
      normalizeProviderProfile({
        name: "علی\u200Cرضا",
        email: EMAIL,
        image: null,
      }).name,
    ).toBe("علی\u200Cرضا");
  });

  it("keeps a zero-width joiner inside an emoji sequence", () => {
    expect(
      normalizeProviderProfile({
        name: "👩\u200D💻 Ada",
        email: EMAIL,
        image: null,
      }).name,
    ).toBe("👩\u200D💻 Ada");
  });

  it("falls back to the email local part for a name made only of format characters", () => {
    expect(
      normalizeProviderProfile({
        name: "\u202E\u200B\u2066",
        email: EMAIL,
        image: null,
      }),
    ).toEqual({ name: "ada", image: null });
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

  it("drops an object whose length cannot be compared to null and keeps the name", () => {
    expect(
      normalizeProviderProfile({
        name: "Ada",
        email: EMAIL,
        image: { length: { toString: 0 } },
      }),
    ).toEqual({ name: "Ada", image: null });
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

  test.prop([
    fc.string({ unit: nameCharacter, maxLength: 400 }),
    fc.oneof(
      fc.string({ unit: "binary" }),
      fc.webUrl({ validSchemes: ["https", "http"] }),
      fc.string({ unit: "binary" }).map((rest) => `https://${rest}`),
    ),
    fc.emailAddress(),
  ])(
    "any name and image become a clean name of at most 100 characters and an https image or null",
    (name, image, email) => {
      const result = normalizeProviderProfile({ name, email, image });

      expect(FORBIDDEN_NAME_CHARACTER.test(result.name)).toBe(false);
      expect(result.name.length).toBeLessThanOrEqual(100);
      expect(result.name.trim()).toBe(result.name);
      if (result.image !== null) {
        expect(result.image.startsWith("https://")).toBe(true);
      }
    },
  );
});

describe("normalizeProviderProfile with separators and blank-looking names", () => {
  it("strips a line separator from the name", () => {
    expect(
      normalizeProviderProfile({
        name: "Ada Lovelace",
        email: EMAIL,
        image: null,
      }).name,
    ).toBe("AdaLovelace");
  });

  it("strips a paragraph separator from the name", () => {
    expect(
      normalizeProviderProfile({
        name: "Ada Lovelace",
        email: EMAIL,
        image: null,
      }).name,
    ).toBe("AdaLovelace");
  });

  it.each([
    ["a Hangul filler", "ㅤ"],
    ["braille blanks around a space", "⠀ ⠀"],
    ["the Hangul choseong and jungseong fillers", "ᅟᅠ"],
    ["a halfwidth Hangul filler", "ﾠ"],
    ["a zero-width joiner alone", "‍"],
    ["line and paragraph separators", "  "],
  ])("falls back to the email local part for %s", (_label, name) => {
    expect(
      normalizeProviderProfile({ name, email: EMAIL, image: null }),
    ).toEqual({ name: "ada", image: null });
  });

  it("keeps a visible letter next to a Hangul filler", () => {
    expect(
      normalizeProviderProfile({ name: "Aㅤ", email: EMAIL, image: null }).name,
    ).toBe("Aㅤ");
  });
});

const plainLocalPart = fc.stringMatching(/^[a-z][a-z0-9]{0,19}$/);

const trickyNameCharacter = fc.oneof(
  fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
  fc.constantFrom(
    " ",
    " ",
    "ᅟ",
    "ᅠ",
    "ㅤ",
    "ﾠ",
    "⠀",
    "‌",
    "‍",
    "​",
    "‮",
    "\u0007",
    " ",
    "a",
  ),
);

describe("normalizeProviderProfile and userNameSchema together", () => {
  test.prop([
    fc.string({ unit: trickyNameCharacter, maxLength: 120 }),
    plainLocalPart,
  ])(
    "always returns a name that userNameSchema accepts when the email local part is a plain word",
    (name, local) => {
      const result = normalizeProviderProfile({
        name,
        email: `${local}@example.com`,
        image: null,
      });

      expect(userNameSchema.safeParse(result.name).success).toBe(true);
    },
  );
});
