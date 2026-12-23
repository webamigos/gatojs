import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { normalizeBackupCode, normalizeTotpCode } from "../two-factor-code";

const whiteSpace = fc.constantFrom("", "", " ", "  ", "\t", "\n", "\u00a0");
const digits = fc.stringMatching(/^[0-9]{6}$/);
const halfOfBackupCode = fc.stringMatching(/^[a-zA-Z0-9]{5}$/);

function typedWithSpaces(code: string, spaces: string[]): string {
  return Array.from(code)
    .map((character, index) => `${spaces[index] ?? ""}${character}`)
    .join("")
    .concat(spaces.at(-1) ?? "");
}

describe("normalizeTotpCode", () => {
  it.each([
    [" 559 145 ", "559145"],
    ["559145", "559145"],
    ["559\u00a0145", "559145"],
    ["\t559\n145", "559145"],
    ["012 345", "012345"],
    ["559-145", "559-145"],
    ["aB 3", "aB3"],
    ["", ""],
    ["   ", ""],
  ])("%j becomes %j", (typed, code) => {
    expect(normalizeTotpCode(typed)).toBe(code);
  });

  test.prop([digits, fc.array(whiteSpace, { minLength: 7, maxLength: 7 })])(
    "white space never changes the six digits",
    (code, spaces) => {
      expect(normalizeTotpCode(typedWithSpaces(code, spaces))).toBe(code);
    },
  );

  test.prop([fc.string({ unit: "grapheme" })])(
    "a cleaned code stays as it is",
    (typed) => {
      const once = normalizeTotpCode(typed);

      expect(normalizeTotpCode(once)).toBe(once);
    },
  );
});

describe("normalizeBackupCode", () => {
  it.each([
    ["aB3dEfG7hJ", "aB3dE-fG7hJ"],
    [" aB3dE-fG7hJ ", "aB3dE-fG7hJ"],
    ["aB3dE-fG7hJ", "aB3dE-fG7hJ"],
    ["aB3dE fG7hJ", "aB3dE-fG7hJ"],
    ["aB3dE - fG7hJ", "aB3dE-fG7hJ"],
    ["Kx9Lm2PqRs", "Kx9Lm-2PqRs"],
    ["abc", "abc"],
    ["aB3dEfG7h", "aB3dEfG7h"],
    ["aB3dEfG7hJk", "aB3dEfG7hJk"],
    ["aB3dE-fG7h", "aB3dE-fG7h"],
    ["", ""],
  ])("%j becomes %j", (typed, code) => {
    expect(normalizeBackupCode(typed)).toBe(code);
  });

  test.prop([
    halfOfBackupCode,
    halfOfBackupCode,
    fc.constantFrom("", "-"),
    fc.array(whiteSpace, { minLength: 12, maxLength: 12 }),
  ])(
    "white space and a missing hyphen never change the characters or their case",
    (left, right, hyphen, spaces) => {
      expect(
        normalizeBackupCode(
          typedWithSpaces(`${left}${hyphen}${right}`, spaces),
        ),
      ).toBe(`${left}-${right}`);
    },
  );

  test.prop([
    fc.oneof(
      fc.string({ unit: "grapheme" }),
      fc.stringMatching(/^[a-zA-Z0-9 -]{8,13}$/),
    ),
  ])("a cleaned code stays as it is", (typed) => {
    const once = normalizeBackupCode(typed);

    expect(normalizeBackupCode(once)).toBe(once);
  });
});
