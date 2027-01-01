import { describe, expect, it } from "vitest";
import { isPastRemoval } from "../removal";
import { aiSummary, pdfExport } from "./flags-fixture";

describe("a flag with removeBy 2027-06-30", () => {
  it.each([
    ["2026-12-31", false],
    ["2027-06-29", false],
    ["2027-06-30", false],
    ["2027-07-01", true],
    ["2028-01-01", true],
  ])("on %s: is past its removal is %s", (today, expected) => {
    expect(isPastRemoval(aiSummary, today)).toBe(expected);
  });
});

describe("a flag that stays", () => {
  it("is never past its removal", () => {
    expect(isPastRemoval(pdfExport, "2099-01-01")).toBe(false);
  });
});
