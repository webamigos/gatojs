import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { codeKey, nameKey } from "../catalog-text";

const anyText = fc.string({ unit: "grapheme" });
const plainText = fc.string({ unit: "grapheme-ascii" });

describe("the key of a code", () => {
  it.each([
    ["AB-1", "AB-1"],
    [" ab-1 ", "AB-1"],
    ["a 1", "A 1"],
    ["00123", "00123"],
    ["maß", "MASS"],
    ["żó\u0142", "ŻÓŁ"],
    ["o\u0301", "\u00d3"],
  ])("of %j is %j", (code, key) => {
    expect(codeKey(code)).toBe(key);
  });

  test.prop([anyText])(
    "is the same for a composed and a split letter",
    (code) => {
      expect(codeKey(code.normalize("NFD"))).toBe(
        codeKey(code.normalize("NFC")),
      );
    },
  );

  test.prop([plainText])("does not see case or spaces at the ends", (code) => {
    expect(codeKey(`  ${code.toLowerCase()} `)).toBe(
      codeKey(code.toUpperCase()),
    );
  });
});

describe("the key of a name", () => {
  it.each([
    ["PCS", "pcs"],
    ["ŻYŁA", "żyła"],
    ["MAẞ", "maß"],
    ["mass", "mass"],
    ["m²", "m²"],
    ["O\u0301", "\u00f3"],
  ])("of %j is %j", (name, key) => {
    expect(nameKey(name)).toBe(key);
  });

  test.prop([anyText])(
    "is the same for a composed and a split letter",
    (name) => {
      expect(nameKey(name.normalize("NFD"))).toBe(
        nameKey(name.normalize("NFC")),
      );
    },
  );

  test.prop([plainText])("does not see the case", (name) => {
    expect(nameKey(name.toUpperCase())).toBe(nameKey(name.toLowerCase()));
  });
});
