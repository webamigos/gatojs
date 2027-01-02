import { describe, expect, it } from "vitest";
import { updateSettingsSchema } from "../settings.schemas";

const VERSION = "2027-03-01T09:00:00.000Z";

describe("the months of keeping", () => {
  it.each([1, 12, 24, 120])("can be %i", (keepMonths) => {
    expect(updateSettingsSchema.parse({ version: null, keepMonths })).toEqual({
      version: null,
      keepMonths,
    });
  });

  it.each([0, 121, -1, 1.5, Number.NaN, Infinity, "12", "", null, undefined])(
    "cannot be %j",
    (keepMonths) => {
      expect(
        updateSettingsSchema.safeParse({ version: VERSION, keepMonths })
          .success,
      ).toBe(false);
    },
  );

  it.each([
    ["no version", { version: undefined }],
    ["a version that is no date", { version: "1" }],
    ["an organization", { organizationId: VERSION }],
  ])("are refused with %s", (_label, fields) => {
    expect(
      updateSettingsSchema.safeParse({
        version: VERSION,
        keepMonths: 12,
        ...fields,
      }).success,
    ).toBe(false);
  });
});
