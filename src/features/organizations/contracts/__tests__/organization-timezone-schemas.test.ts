import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { updateOrganizationTimezoneSchema } from "../organization-timezone.schemas";

describe("updateOrganizationTimezoneSchema", () => {
  it("accepts an IANA zone", () => {
    expect(
      updateOrganizationTimezoneSchema.safeParse({ timezone: "Europe/Warsaw" }),
    ).toEqual({ success: true, data: { timezone: "Europe/Warsaw" } });
  });

  it("accepts null as the app default", () => {
    expect(
      updateOrganizationTimezoneSchema.safeParse({ timezone: null }),
    ).toEqual({ success: true, data: { timezone: null } });
  });

  it("accepts UTC", () => {
    expect(
      updateOrganizationTimezoneSchema.safeParse({ timezone: "UTC" }).success,
    ).toBe(true);
  });

  it.each([
    ["an unknown zone", { timezone: "Mars/Base" }],
    ["an empty string", { timezone: "" }],
    ["a missing field", {}],
    ["undefined", { timezone: undefined }],
    ["a number", { timezone: 42 }],
    ["an offset instead of a zone", { timezone: "+01:00 Warsaw" }],
  ])("rejects %s", (_label, input) => {
    expect(updateOrganizationTimezoneSchema.safeParse(input).success).toBe(
      false,
    );
  });

  it("drops an organizationId smuggled into the input", () => {
    const parsed = updateOrganizationTimezoneSchema.safeParse({
      timezone: "Europe/Warsaw",
      organizationId: "org-b",
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({ timezone: "Europe/Warsaw" });
  });

  test.prop([fc.constantFrom(...Intl.supportedValuesOf("timeZone"))])(
    "accepts every zone the runtime supports",
    (zone) => {
      expect(
        updateOrganizationTimezoneSchema.safeParse({ timezone: zone }),
      ).toEqual({ success: true, data: { timezone: zone } });
    },
  );
});
