// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  USER_IMAGE_MAX_LENGTH,
  USER_NAME_MAX_LENGTH,
  profileProblems,
  userImageSchema,
  userNameSchema,
} from "../user-profile-rules";

const CONTROL_CHARACTERS = [
  "\u0000",
  "\u0007",
  "\u0008",
  "\t",
  "\n",
  "\u000b",
  "\u000c",
  "\r",
  "\u001b",
  "\u001f",
  "\u007f",
  "\u0080",
  "\u0085",
  "\u009f",
];

const FORMAT_CHARACTERS = [
  "\u00ad",
  "\u061c",
  "\u200b",
  "\u200e",
  "\u200f",
  "\u202a",
  "\u202d",
  "\u202e",
  "\u2066",
  "\u2067",
  "\u2069",
  "\ufeff",
];

const UNCOMPARABLE_LENGTH = { length: { toString: 0 } };

const presentNonString = fc
  .oneof(fc.anything(), fc.record({ length: fc.anything() }))
  .filter(
    (value) =>
      typeof value !== "string" && value !== null && value !== undefined,
  );

const visibleCharacter = fc.constantFrom(
  "a",
  "Z",
  "ł",
  "Ż",
  "é",
  "-",
  "'",
  ".",
  "0",
  "名",
);

const BLANK_OR_JOINER = /\s|\u200C|\u200D|\u115F|\u1160|\u3164|\uFFA0|\u2800/gu;

const characterWithoutControl = fc
  .string({ unit: "binary", minLength: 1, maxLength: 1 })
  .filter(
    (value) => !/(?![\u200C\u200D])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value),
  );

const nameWithoutControl = fc
  .string({ unit: characterWithoutControl, minLength: 1, maxLength: 100 })
  .filter(
    (value) =>
      value.length <= 100 && value.replace(BLANK_OR_JOINER, "").length > 0,
  );

describe("profile limit constants", () => {
  it("limits a name to 100 characters", () => {
    expect(USER_NAME_MAX_LENGTH).toBe(100);
  });

  it("limits an image address to 2048 characters", () => {
    expect(USER_IMAGE_MAX_LENGTH).toBe(2048);
  });
});

describe("profileProblems for the name", () => {
  it.each([
    ["a short name", "Ann"],
    ["a name of exactly 100 characters", "a".repeat(100)],
    ["a name with spaces around it", " Ann "],
    ["a single character", "A"],
    ["a name with Polish letters", "Łucja Żółć"],
    ["100 characters inside surrounding spaces", `   ${"a".repeat(100)}   `],
  ])("accepts %s", (_label, name) => {
    expect(profileProblems({ name })).toEqual([]);
  });

  it.each([
    ["a name of 101 characters", "a".repeat(101)],
    ["an empty name", ""],
    ["a name made only of spaces", "   "],
    ["a name with a line break inside", "Ann\nBob"],
    ["a name with a bell character", "Ann\u0007"],
    ["a name with a carriage return inside", "Ann\rBob"],
    ["a name with a delete character", "Ann\u007fBob"],
    ["a name with a next-line character", "Ann\u0085Bob"],
    ["a name with a NUL character", "Ann\u0000Bob"],
  ])("refuses %s", (_label, name) => {
    expect(profileProblems({ name })).toEqual(["INVALID_NAME"]);
  });

  it.each([
    ["a number", 42],
    ["null", null],
    ["an object", { first: "Ann" }],
    ["an array", ["Ann"]],
    ["a boolean", true],
  ])("refuses %s instead of a string", (_label, name) => {
    expect(profileProblems({ name })).toEqual(["INVALID_NAME"]);
  });

  it.each(FORMAT_CHARACTERS)(
    "refuses the format character %j between two letters",
    (format) => {
      expect(profileProblems({ name: `An${format}na` })).toEqual([
        "INVALID_NAME",
      ]);
    },
  );

  it("refuses a name that ends with a right-to-left override", () => {
    expect(profileProblems({ name: "Anna\u202e" })).toEqual(["INVALID_NAME"]);
  });

  it.each(CONTROL_CHARACTERS)(
    "refuses the control character %j between two letters",
    (control) => {
      expect(profileProblems({ name: `An${control}na` })).toEqual([
        "INVALID_NAME",
      ]);
    },
  );
});

describe("profileProblems for the image", () => {
  it.each([
    ["null", null],
    ["an https address", "https://cdn.example.com/a.png"],
    [
      "an https address of exactly 2048 characters",
      `https://example.com/${"a".repeat(2028)}`,
    ],
  ])("accepts %s", (_label, image) => {
    expect(profileProblems({ image })).toEqual([]);
  });

  it.each([
    ["an http address", "http://cdn.example.com/a.png"],
    ["a javascript address", "javascript:alert(1)"],
    ["a data address", "data:image/png;base64,AAAA"],
    ["an ftp address", "ftp://x"],
    ["a scheme that only starts with https", "httpss://cdn.example.com/a.png"],
    [
      "an address with a user and a password",
      "https://user:pass@example.com/a.png",
    ],
    ["an address with a user only", "https://user@example.com/a.png"],
    ["an address with a password only", "https://:pass@example.com/a.png"],
    [
      "an https address of 2049 characters",
      `https://example.com/${"a".repeat(2029)}`,
    ],
    ["an empty string", ""],
    ["text that is not an address", "not a url"],
    ["a number", 42],
  ])("refuses %s", (_label, image) => {
    expect(profileProblems({ image })).toEqual(["INVALID_IMAGE"]);
  });
});

describe("profileProblems with several keys", () => {
  it("reports the name and then the image", () => {
    expect(profileProblems({ name: "", image: "ftp://x" })).toEqual([
      "INVALID_NAME",
      "INVALID_IMAGE",
    ]);
  });

  it("checks nothing when no key is present", () => {
    expect(profileProblems({})).toEqual([]);
  });

  it("reports only the image when the name is valid", () => {
    expect(
      profileProblems({ name: "Ann", image: "http://cdn.example.com/a.png" }),
    ).toEqual(["INVALID_IMAGE"]);
  });

  it("reports only the name when the image is valid", () => {
    expect(
      profileProblems({
        name: "a".repeat(101),
        image: "https://cdn.example.com/a.png",
      }),
    ).toEqual(["INVALID_NAME"]);
  });
});

describe("userNameSchema", () => {
  it("returns the trimmed name", () => {
    expect(userNameSchema.parse("  Anna  ")).toBe("Anna");
  });

  it("refuses a name of 101 characters", () => {
    expect(userNameSchema.safeParse("a".repeat(101)).success).toBe(false);
  });

  it("refuses a name with a line break inside", () => {
    expect(userNameSchema.safeParse("Ann\nBob").success).toBe(false);
  });

  it("accepts a Persian name with a zero-width non-joiner", () => {
    expect(userNameSchema.parse("علی\u200Cرضا")).toBe("علی\u200Cرضا");
  });

  it("accepts a name with an emoji sequence joined by a zero-width joiner", () => {
    expect(userNameSchema.parse("👩\u200D💻 Ada")).toBe("👩\u200D💻 Ada");
  });

  it("refuses a name with a right-to-left override inside", () => {
    expect(userNameSchema.safeParse("Ann\u202eBob").success).toBe(false);
  });
});

describe("userImageSchema", () => {
  it("accepts null", () => {
    expect(userImageSchema.parse(null)).toBeNull();
  });

  it("accepts an https address", () => {
    expect(userImageSchema.parse("https://cdn.example.com/a.png")).toBe(
      "https://cdn.example.com/a.png",
    );
  });

  it("refuses an http address", () => {
    expect(
      userImageSchema.safeParse("http://cdn.example.com/a.png").success,
    ).toBe(false);
  });
});

describe("profileProblems properties", () => {
  test.prop([
    fc.string({ maxLength: 40 }),
    visibleCharacter,
    fc.constantFrom(...CONTROL_CHARACTERS),
    visibleCharacter,
    fc.string({ maxLength: 40 }),
  ])(
    "a name with a control character inside is always refused",
    (prefix, before, control, after, suffix) => {
      expect(
        profileProblems({
          name: `${prefix}${before}${control}${after}${suffix}`,
        }),
      ).toContain("INVALID_NAME");
    },
  );

  test.prop([
    fc.string({ maxLength: 40 }),
    visibleCharacter,
    fc.constantFrom(...FORMAT_CHARACTERS),
    visibleCharacter,
    fc.string({ maxLength: 40 }),
  ])(
    "a name with a format character inside is always refused",
    (prefix, before, format, after, suffix) => {
      expect(
        profileProblems({
          name: `${prefix}${before}${format}${after}${suffix}`,
        }),
      ).toContain("INVALID_NAME");
    },
  );

  test.prop([nameWithoutControl])(
    "a name of 1 to 100 characters without control, format or separator characters that has a visible character passes",
    (name) => {
      expect(profileProblems({ name })).toEqual([]);
    },
  );

  test.prop([
    fc
      .string({ minLength: 101, maxLength: 300 })
      .filter((value) => value.trim().length > 100),
  ])("a name longer than 100 characters after trimming is refused", (name) => {
    expect(profileProblems({ name })).toEqual(["INVALID_NAME"]);
  });
});

describe("userNameSchema with line separators and blank-looking names", () => {
  it.each([
    ["a plain name", "Ada Lovelace"],
    ["a Persian name with a zero-width non-joiner", "زهرا‌محمدی"],
    ["a visible letter next to a Hangul filler", "Aㅤ"],
  ])("accepts %s", (_label, name) => {
    expect(userNameSchema.safeParse(name).success).toBe(true);
  });

  it.each([
    ["a line separator inside", "Ada Lovelace"],
    ["a paragraph separator at the end", "Ada "],
    ["a Hangul filler alone", "ㅤ"],
    ["two braille blanks", "⠀⠀"],
    ["the Hangul choseong and jungseong fillers", "ᅟᅠ"],
    ["a halfwidth Hangul filler", "ﾠ"],
    ["a zero-width joiner alone", "‍"],
    ["a zero-width non-joiner alone", "‌"],
    ["blank fillers between spaces", " ㅤ ⠀ "],
    ["every blank filler and joiner together", "ᅟᅠㅤﾠ⠀‌‍"],
  ])("refuses %s", (_label, name) => {
    expect(userNameSchema.safeParse(name).success).toBe(false);
  });

  it.each(["ᅟ", "ᅠ", "ㅤ", "ﾠ", "⠀"])(
    "refuses the blank filler %j on its own",
    (filler) => {
      expect(userNameSchema.safeParse(filler).success).toBe(false);
    },
  );

  it.each([" ", " "])(
    "refuses the separator %j between two letters",
    (separator) => {
      expect(userNameSchema.safeParse(`An${separator}na`).success).toBe(false);
    },
  );

  it("reports a name with a line separator as INVALID_NAME", () => {
    expect(profileProblems({ name: "Ada Lovelace" })).toEqual(["INVALID_NAME"]);
  });

  it("reports a blank-looking name as INVALID_NAME", () => {
    expect(profileProblems({ name: "ㅤ" })).toEqual(["INVALID_NAME"]);
  });
});

const FORBIDDEN_IN_ACCEPTED_NAME = /[\p{Cc}\p{Zl}\p{Zp}]|(?![‌‍])\p{Cf}/u;

const trickyCharacter = fc.oneof(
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
    "\t",
    "a",
  ),
);

describe("userNameSchema properties for separators and blank names", () => {
  test.prop([fc.string({ unit: trickyCharacter, maxLength: 30 })])(
    "an accepted name has no control, line or paragraph separator, or format character other than the joiners",
    (name) => {
      const parsed = userNameSchema.safeParse(name);

      if (parsed.success) {
        expect(FORBIDDEN_IN_ACCEPTED_NAME.test(parsed.data)).toBe(false);
      }
    },
  );

  test.prop([fc.string({ unit: trickyCharacter, maxLength: 30 })])(
    "an accepted name keeps a visible character after removing white space, joiners and blank fillers",
    (name) => {
      const parsed = userNameSchema.safeParse(name);

      if (parsed.success) {
        expect(parsed.data.replace(BLANK_OR_JOINER, "").length).toBeGreaterThan(
          0,
        );
      }
    },
  );

  test.prop([
    fc.string({
      unit: fc.constantFrom(" ", "ᅟ", "ᅠ", "ㅤ", "ﾠ", "⠀", "‌", "‍"),
      minLength: 1,
      maxLength: 30,
    }),
  ])(
    "a name made only of white space, joiners and blank fillers is refused",
    (name) => {
      expect(userNameSchema.safeParse(name).success).toBe(false);
    },
  );
});

describe("profile rules for a value that is not a string but has a length", () => {
  it("userNameSchema refuses an object whose length cannot be compared with one invalid_type issue", () => {
    const parsed = userNameSchema.safeParse(UNCOMPARABLE_LENGTH);

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.code)).toEqual([
      "invalid_type",
    ]);
  });

  it("userImageSchema refuses an object whose length cannot be compared with one invalid_type issue", () => {
    const parsed = userImageSchema.safeParse(UNCOMPARABLE_LENGTH);

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.code)).toEqual([
      "invalid_type",
    ]);
  });

  it("userNameSchema reports only the type of an object whose length is over the limit", () => {
    const parsed = userNameSchema.safeParse({ length: 101 });

    expect(parsed.error?.issues.map((issue) => issue.code)).toEqual([
      "invalid_type",
    ]);
  });

  it("userImageSchema reports only the type of an object whose length is over the limit", () => {
    const parsed = userImageSchema.safeParse({ length: 2049 });

    expect(parsed.error?.issues.map((issue) => issue.code)).toEqual([
      "invalid_type",
    ]);
  });

  it("profileProblems reports a name whose length cannot be compared", () => {
    expect(profileProblems({ name: UNCOMPARABLE_LENGTH })).toEqual([
      "INVALID_NAME",
    ]);
  });

  it("profileProblems reports an image whose length cannot be compared", () => {
    expect(profileProblems({ image: UNCOMPARABLE_LENGTH })).toEqual([
      "INVALID_IMAGE",
    ]);
  });

  it("profileProblems reports a name and an image whose lengths cannot be compared", () => {
    expect(
      profileProblems({
        name: UNCOMPARABLE_LENGTH,
        image: UNCOMPARABLE_LENGTH,
      }),
    ).toEqual(["INVALID_NAME", "INVALID_IMAGE"]);
  });

  test.prop([presentNonString], { examples: [[UNCOMPARABLE_LENGTH]] })(
    "profileProblems refuses any present value that is not a string as a name and as an image",
    (value) => {
      expect(profileProblems({ name: value, image: value })).toEqual([
        "INVALID_NAME",
        "INVALID_IMAGE",
      ]);
    },
  );
});
