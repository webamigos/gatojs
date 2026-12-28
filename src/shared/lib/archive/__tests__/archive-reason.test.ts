import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  ARCHIVE_REASON_MAX_LENGTH,
  checkArchiveReason,
} from "../archive-reason";

const REQUIRED = { code: "core.archive-reason-required" };
const TOO_LONG = { code: "core.archive-reason-too-long" };
const NO_REASON = { reason: null };

const anyRule = fc.constantFrom("required" as const, "optional" as const);

describe("checkArchiveReason", () => {
  it("allows 1,000 characters", () => {
    expect(ARCHIVE_REASON_MAX_LENGTH).toBe(1_000);
  });

  it.each([undefined, "", "   ", "\n\t"])(
    "asks for a required reason when the text is %j",
    (text) => {
      expect(checkArchiveReason("required", text)).toEqual(REQUIRED);
    },
  );

  it.each([undefined, "", "   ", "\n\t"])(
    "takes %j as no reason when the reason is optional",
    (text) => {
      expect(checkArchiveReason("optional", text)).toEqual(NO_REASON);
    },
  );

  it.each(["\u200b\u2060", "\u200b", " \u200b ", "\u200b\n\u2060", "\u00ad"])(
    "takes the invisible characters %j as an empty text",
    (text) => {
      expect(checkArchiveReason("required", text)).toEqual(REQUIRED);
      expect(checkArchiveReason("optional", text)).toEqual(NO_REASON);
    },
  );

  it.each([
    "Dupli\u200bcate",
    "Duplicate\u2060",
    "\u200bDuplicate",
    "\u{1f468}\u200d\u{1f469}",
    "\u{1f5c4}\ufe0f",
  ])("keeps the visible reason %j as it was written", (text) => {
    expect(checkArchiveReason("required", text)).toEqual({ reason: text });
    expect(checkArchiveReason("optional", text)).toEqual({ reason: text });
  });

  test.prop([fc.stringMatching(/^[ \n\u200b\u2060]{0,40}$/)])(
    "never takes a mix of spaces and invisible characters as a reason",
    (text) => {
      expect(checkArchiveReason("required", text)).toEqual(REQUIRED);
      expect(checkArchiveReason("optional", text)).toEqual(NO_REASON);
    },
  );

  it.each(["required", "optional"] as const)(
    "trims a reason that is %s and keeps the spaces inside",
    (rule) => {
      expect(
        checkArchiveReason(rule, "  Duplicate of  REQ/1/01/2027 \n"),
      ).toEqual({ reason: "Duplicate of  REQ/1/01/2027" });
    },
  );

  it.each(["required", "optional"] as const)(
    "counts the characters of a reason that is %s after trimming",
    (rule) => {
      const longest = "x".repeat(1_000);

      expect(checkArchiveReason(rule, longest)).toEqual({ reason: longest });
      expect(checkArchiveReason(rule, ` ${longest} `)).toEqual({
        reason: longest,
      });
      expect(checkArchiveReason(rule, `${longest}x`)).toEqual(TOO_LONG);
      expect(checkArchiveReason(rule, ` ${longest}x `)).toEqual(TOO_LONG);
      expect(checkArchiveReason(rule, " ".repeat(1_001))).toEqual(
        rule === "required" ? REQUIRED : NO_REASON,
      );
    },
  );

  it.each([undefined, "", "Duplicate", "x".repeat(1_001)])(
    "ignores the text when the archive has no reason",
    (text) => {
      expect(checkArchiveReason(undefined, text)).toEqual(NO_REASON);
    },
  );

  test.prop([anyRule, fc.string(), fc.stringMatching(/^[ \t\n]*$/)])(
    "gives the same answer with and without spaces around the text",
    (rule, text, spaces) => {
      expect(checkArchiveReason(rule, `${spaces}${text}${spaces}`)).toEqual(
        checkArchiveReason(rule, text),
      );
    },
  );

  test.prop([anyRule, fc.string({ maxLength: 1_200, size: "max" })])(
    "accepts only a trimmed text of 1 to 1,000 characters, or none",
    (rule, text) => {
      const checked = checkArchiveReason(rule, text);

      if ("reason" in checked && checked.reason !== null) {
        expect(checked.reason).toMatch(/^\S(?:[^]{0,998}\S)?$/);
        expect(text).toContain(checked.reason);
      }
    },
  );
});
