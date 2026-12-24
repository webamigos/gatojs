import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { defineNumbering } from "../../define-numbering";
import { claimNumber } from "../claim-number";

const freeText = defineNumbering({
  key: "free-text.request",
  model: "OrganizationModuleSetup",
  field: "moduleKey",
  format: "REQ/{n}/{MM}/{YYYY}",
  reset: "monthly",
  manual: "free",
});

const context = {
  organizationId: "0190a000-0000-7000-8000-000000000001",
  timezone: "Europe/Warsaw",
};

const untouchedDatabase = {} as Parameters<typeof claimNumber>[0];

function claim(text: string) {
  return claimNumber(untouchedDatabase, context, freeText, text);
}

const NUMBER_INVALID = {
  name: "DomainError",
  code: "numbering.number-invalid",
};

const letters = fc.stringMatching(/^[A-Za-z0-9]{1,20}$/);

const refusedCharacters = fc
  .oneof(
    fc.integer({ min: 0x00, max: 0x1f }),
    fc.integer({ min: 0x7f, max: 0x9f }),
    fc.integer({ min: 0x200b, max: 0x200f }),
    fc.integer({ min: 0x202a, max: 0x202e }),
    fc.integer({ min: 0x2060, max: 0x2064 }),
    fc.integer({ min: 0x2066, max: 0x206f }),
    fc.integer({ min: 0xd800, max: 0xdfff }),
    fc.integer({ min: 0xe0020, max: 0xe007f }),
    fc.constantFrom(0xad, 0x61c, 0xfeff),
  )
  .map((codePoint) => String.fromCodePoint(codePoint));

describe("free text as a number", () => {
  it.each([
    ["a tab", "OLD\t17"],
    ["a bell", "OLD\u000717"],
    ["a delete character", "OLD\u007f17"],
    ["a C1 control character", "OLD\u008517"],
    ["a soft hyphen", "OLD\u00ad17"],
    ["a zero-width space", "OLD\u200b17"],
    ["a zero-width space at the end", "OLD-17\u200b"],
    ["a right-to-left mark at the start", "\u200fOLD-17"],
    ["a right-to-left override", "OLD\u202e17"],
    ["a bidi isolate", "OLD\u206617\u2069"],
    ["a byte order mark inside", "OLD\ufeff17"],
    ["an invisible tag character", "OLD\u{e0041}17"],
    ["a lone high surrogate", "OLD\ud83d17"],
    ["a lone low surrogate", "OLD\ude0017"],
    ["only a zero-width space", "\u200b"],
  ])("is refused with %s", async (_character, text) => {
    await expect(claim(text)).rejects.toMatchObject(NUMBER_INVALID);
  });

  test.prop([letters, refusedCharacters, letters])(
    "is refused with any control, format or lone surrogate character inside",
    async (before, character, after) => {
      await expect(claim(before + character + after)).rejects.toMatchObject(
        NUMBER_INVALID,
      );
    },
  );

  it.each([
    ["accents", "Zażółć gęślą jaźń 17"],
    ["a combining accent", "Cafe\u0301 17"],
    ["spaces inside", "OLD 17 A"],
    ["a slash, a dash and an equals sign", "FV/2027-01=17"],
    ["another alphabet", "Счёт №17"],
    ["a character written as a surrogate pair", "OLD 😀 17"],
  ])("is accepted with %s", async (_characters, text) => {
    expect(await claim(text)).toEqual({
      number: text,
      value: null,
      skipped: 0,
    });
  });

  it("still loses a tab and a line break around it", async () => {
    expect(await claim("\tOLD-17\n")).toEqual({
      number: "OLD-17",
      value: null,
      skipped: 0,
    });
  });
});
