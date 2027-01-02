import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { phoneHref } from "../phone-href";

const digits = fc.stringMatching(/^[0-9]{3,15}$/);
const separators = fc.array(fc.constantFrom("", " ", "-", ".", "(", ")"), {
  minLength: 15,
  maxLength: 15,
});
const wordsWithoutDigits = fc.stringMatching(/^[a-zA-Z .:()-]{0,20}$/);

describe("the link of a phone", () => {
  it.each([
    ["+48 58 555 01 20", "tel:+48585550120"],
    ["(22) 123-45-67", "tel:221234567"],
    ["22 123 45 67 ext. 12", "tel:221234567"],
    ["tel. 600 555 014", "tel:600555014"],
    ["600.555.014", "tel:600555014"],
    ["600555014", "tel:600555014"],
    ["Anna: +48 600 555 014", "tel:+48600555014"],
    ["22 123 45 67, 600 555 014", "tel:221234567"],
    ["+48 22 123 45 67 / +48 600 555 014", "tel:+48221234567"],
  ])("of %j is %s", (phone, href) => {
    expect(phoneHref(phone)).toBe(href);
  });

  it.each(["ask at the desk", "", "   ", "+", "( - )"])(
    "is none for %j",
    (phone) => {
      expect(phoneHref(phone)).toBeNull();
    },
  );

  test.prop([digits, separators, fc.constantFrom("", "+")])(
    "keeps every digit in order, whatever separates them",
    (number, between, plus) => {
      const written = number
        .split("")
        .map((digit, index) => digit + between[index])
        .join("");

      expect(phoneHref(plus + written)).toBe(`tel:${plus}${number}`);
    },
  );

  test.prop([wordsWithoutDigits])("is none without a digit", (text) => {
    expect(phoneHref(text)).toBeNull();
  });

  test.prop([fc.string()])("has only digits and a plus", (text) => {
    expect(phoneHref(text) ?? "tel:0").toMatch(/^tel:\+?[0-9]+$/);
  });
});
