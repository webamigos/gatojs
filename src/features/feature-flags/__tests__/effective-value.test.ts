import { describe, expect, it } from "vitest";
import { effectiveValue } from "../effective-value";
import { aiSummary, pdfExport } from "./flags-fixture";

const offByDefault = aiSummary;
const onByDefault = pdfExport;

describe("the value of a flag that is off by default", () => {
  it.each([
    [undefined, undefined, false],
    [undefined, true, true],
    [undefined, false, false],
    ["on", undefined, true],
    ["on", true, true],
    ["on", false, false],
    ["off-for-everybody", undefined, false],
    ["off-for-everybody", true, false],
    ["off-for-everybody", false, false],
  ] as const)(
    "with %s for the app and %s for the organization is %s",
    (app, organization, expected) => {
      expect(effectiveValue(offByDefault, { app, organization })).toBe(
        expected,
      );
    },
  );
});

describe("the value of a flag that is on by default", () => {
  it.each([
    [undefined, undefined, true],
    [undefined, true, true],
    [undefined, false, false],
    ["on", undefined, true],
    ["on", true, true],
    ["on", false, false],
    ["off-for-everybody", undefined, false],
    ["off-for-everybody", true, false],
    ["off-for-everybody", false, false],
  ] as const)(
    "with %s for the app and %s for the organization is %s",
    (app, organization, expected) => {
      expect(effectiveValue(onByDefault, { app, organization })).toBe(expected);
    },
  );
});
