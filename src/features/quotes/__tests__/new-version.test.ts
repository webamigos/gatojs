import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { newVersionRefusal } from "../contracts/new-version";
import {
  createVersionSchema,
  readShownVersion,
} from "../contracts/new-version.schemas";
import type { QuoteStatus } from "../contracts/quote-status";

const VERSION_ID = "0190a000-0000-7000-8000-000000000101";

const withStatuses = (...statuses: QuoteStatus[]) =>
  statuses.map((status) => ({ status }));

describe("a new version", () => {
  it.each<[QuoteStatus[], string | null]>([
    [["sent"], null],
    [["rejected"], null],
    [["expired"], null],
    [["sent", "superseded", "superseded"], null],
    [["draft"], "quotes.version-in-work"],
    [["pending_approval"], "quotes.version-in-work"],
    [["approved"], "quotes.version-in-work"],
    [["draft", "sent"], "quotes.version-in-work"],
    [["sent", "draft"], "quotes.version-in-work"],
    [["approved", "rejected", "superseded"], "quotes.version-in-work"],
    [["accepted"], "quotes.already-accepted"],
    [["rejected", "accepted"], "quotes.already-accepted"],
    [["accepted", "superseded"], "quotes.already-accepted"],
  ])("of a quote with versions %j is refused with %j", (statuses, refusal) => {
    expect(newVersionRefusal(withStatuses(...statuses))).toBe(refusal);
  });

  it("is refused when one is accepted and another in work", () => {
    expect(newVersionRefusal(withStatuses("approved", "accepted"))).toMatch(
      /^quotes\.(already-accepted|version-in-work)$/,
    );
  });

  it("is asked for with the id of a version and nothing else", () => {
    expect(createVersionSchema.parse({ versionId: VERSION_ID })).toEqual({
      versionId: VERSION_ID,
    });
    for (const wrong of [
      {},
      { versionId: "1" },
      { versionId: VERSION_ID, versionNumber: 2 },
    ]) {
      expect(createVersionSchema.safeParse(wrong).success).toBe(false);
    }
  });
});

describe("the number of a version in the address", () => {
  it.each([
    ["1", 1],
    ["2", 2],
    ["10", 10],
    ["999999999", 999_999_999],
    [undefined, undefined],
  ])("%j is %j", (param, number) => {
    expect(readShownVersion(param)).toBe(number);
  });

  it.each([
    ["0"],
    ["-1"],
    ["+1"],
    ["1.5"],
    ["01"],
    ["1e3"],
    ["0x1"],
    [" 1"],
    ["1 "],
    ["1\n"],
    ["abc"],
    [""],
    ["1000000000"],
    ["٢"],
    [["1", "2"]],
    [["1"]],
    [[]],
  ])("%j names no version", (param) => {
    expect(readShownVersion(param)).toBeNull();
  });

  test.prop([fc.integer({ min: 1, max: 999_999_999 })])(
    "every number that the app writes is read back",
    (number) => {
      expect(readShownVersion(String(number))).toBe(number);
    },
  );

  test.prop([fc.string()])(
    "any other text is null or a whole number above zero, never an error",
    (text) => {
      const number = readShownVersion(text);
      expect(
        number === null ||
          (Number.isInteger(number) && String(number) === text && text > "0"),
      ).toBe(true);
    },
  );
});
