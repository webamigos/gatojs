import { describe, expect, it } from "vitest";
import { changedSettings } from "../services/settings";

const SAVED = {
  version: "2027-03-01T09:00:00.000Z",
  approvalsOn: true,
  maxDiscountPercent: "10",
  validForDays: 30,
  linkDaysAfterEnd: 90,
  consentText: { en: "I accept", pl: "Akceptuję" },
};
const { version: _version, ...TYPED } = SAVED;

describe("the changed settings", () => {
  it("are none when the values are the same", () => {
    expect(changedSettings(SAVED, structuredClone(TYPED))).toEqual([]);
    expect(
      changedSettings(SAVED, {
        ...TYPED,
        consentText: { pl: "Akceptuję", en: "I accept" },
      }),
    ).toEqual([]);
  });

  it.each([
    ["approvalsOn", { approvalsOn: false }],
    ["maxDiscountPercent", { maxDiscountPercent: "10.01" }],
    ["validForDays", { validForDays: 31 }],
    ["linkDaysAfterEnd", { linkDaysAfterEnd: 0 }],
    ["consentText", { consentText: { en: "I agree", pl: "Akceptuję" } }],
    ["consentText", { consentText: { en: "I accept", pl: null } }],
  ])("name only %s for %j", (field, change) => {
    expect(changedSettings(SAVED, { ...TYPED, ...change })).toEqual([field]);
  });

  it("name every changed field once", () => {
    expect(
      changedSettings(SAVED, {
        approvalsOn: false,
        maxDiscountPercent: "0",
        validForDays: 1,
        linkDaysAfterEnd: 1,
        consentText: { en: null, pl: null },
      }).toSorted(),
    ).toEqual([
      "approvalsOn",
      "consentText",
      "linkDaysAfterEnd",
      "maxDiscountPercent",
      "validForDays",
    ]);
  });
});
