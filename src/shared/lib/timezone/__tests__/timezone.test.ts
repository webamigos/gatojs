import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_TIMEZONE,
  formatDateTime,
  isIanaTimeZone,
  resolveTimezone,
} from "@/shared/lib/timezone";

const SPRING_FORWARD = new Date("2026-03-29T01:30:00Z");

const SUPPORTED_ZONES = Intl.supportedValuesOf("timeZone");

describe("DEFAULT_TIMEZONE", () => {
  it("is UTC", () => {
    expect(DEFAULT_TIMEZONE).toBe("UTC");
  });
});

describe("isIanaTimeZone", () => {
  it.each(["UTC", "Europe/Warsaw", "America/New_York", "Asia/Tokyo"])(
    "accepts %s",
    (zone) => {
      expect(isIanaTimeZone(zone)).toBe(true);
    },
  );

  it.each([
    "",
    "europe/warsaw",
    "EUROPE/WARSAW",
    "utc",
    "CET+1",
    "Mars/Base",
    " Europe/Warsaw",
    "Europe/Warsaw ",
    "organization",
  ])("rejects %j", (value) => {
    expect(isIanaTimeZone(value)).toBe(false);
  });

  test.prop([fc.constantFrom(...SUPPORTED_ZONES)])(
    "accepts every zone the runtime lists as supported",
    (zone) => {
      expect(isIanaTimeZone(zone)).toBe(true);
    },
  );

  test.prop([fc.constantFrom(...SUPPORTED_ZONES)])(
    "rejects the lowercased form of a supported zone",
    (zone) => {
      expect(isIanaTimeZone(zone.toLowerCase())).toBe(false);
    },
  );

  test.prop([fc.stringMatching(/^[a-z0-9_+-]{1,20}(\/[a-z0-9_+-]{1,20})?$/)])(
    "rejects a non-empty string without capital letters",
    (value) => {
      expect(isIanaTimeZone(value)).toBe(false);
    },
  );
});

describe("resolveTimezone", () => {
  it("falls back to the app zone when the organization has no zone", () => {
    expect(resolveTimezone(null, "Europe/Warsaw")).toBe("Europe/Warsaw");
  });

  it("falls back to the app zone when the organization zone is undefined", () => {
    expect(resolveTimezone(undefined, "Europe/Warsaw")).toBe("Europe/Warsaw");
  });

  it("prefers the organization zone over the app zone", () => {
    expect(resolveTimezone("America/New_York", "Europe/Warsaw")).toBe(
      "America/New_York",
    );
  });

  it("returns the organization zone when there is no app zone", () => {
    expect(resolveTimezone("Asia/Tokyo", undefined)).toBe("Asia/Tokyo");
  });

  it("returns UTC when neither zone is set (null organization zone)", () => {
    expect(resolveTimezone(null, undefined)).toBe("UTC");
  });

  it("returns UTC when neither zone is set (undefined organization zone)", () => {
    expect(resolveTimezone(undefined, undefined)).toBe("UTC");
  });

  test.prop([fc.string(), fc.option(fc.string(), { nil: undefined })])(
    "returns the organization zone whenever it is a string",
    (organizationZone, appZone) => {
      expect(resolveTimezone(organizationZone, appZone)).toBe(organizationZone);
    },
  );

  test.prop([fc.constantFrom(null, undefined), fc.string()])(
    "returns the app zone whenever the organization zone is missing",
    (organizationZone, appZone) => {
      expect(resolveTimezone(organizationZone, appZone)).toBe(appZone);
    },
  );
});

describe("formatDateTime", () => {
  it("formats date and time in the given zone by default (Warsaw after the DST switch)", () => {
    expect(
      formatDateTime(SPRING_FORWARD, {
        timeZone: "Europe/Warsaw",
        locale: "pl",
      }),
    ).toBe("29.03.2026, 03:30");
  });

  it("style dateTime matches the default", () => {
    expect(
      formatDateTime(SPRING_FORWARD, {
        timeZone: "Europe/Warsaw",
        locale: "pl",
        style: "dateTime",
      }),
    ).toBe("29.03.2026, 03:30");
  });

  it("style date drops the time", () => {
    expect(
      formatDateTime(SPRING_FORWARD, {
        timeZone: "Europe/Warsaw",
        locale: "pl",
        style: "date",
      }),
    ).toBe("29.03.2026");
  });

  it("style dateTimeWithSeconds adds the seconds", () => {
    expect(
      formatDateTime(SPRING_FORWARD, {
        timeZone: "Europe/Warsaw",
        locale: "pl",
        style: "dateTimeWithSeconds",
      }),
    ).toBe("29.03.2026, 03:30:00");
  });

  it("formats in UTC when the zone is UTC", () => {
    expect(
      formatDateTime(SPRING_FORWARD, { timeZone: "UTC", locale: "pl" }),
    ).toBe("29.03.2026, 01:30");
  });

  it("uses the given locale", () => {
    expect(
      formatDateTime(SPRING_FORWARD, {
        timeZone: "Europe/Warsaw",
        locale: "en",
        style: "date",
      }),
    ).toBe("3/29/26");
  });

  describe("when the process time zone is not UTC", () => {
    let previousTz: string | undefined;

    beforeEach(() => {
      previousTz = process.env.TZ;
      process.env.TZ = "America/New_York";
    });

    afterEach(() => {
      if (previousTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = previousTz;
      }
    });

    it("still formats UTC as UTC, not as the process zone", () => {
      expect(
        formatDateTime(SPRING_FORWARD, { timeZone: "UTC", locale: "pl" }),
      ).toBe("29.03.2026, 01:30");
    });

    it("still formats Warsaw as Warsaw, not as the process zone", () => {
      expect(
        formatDateTime(SPRING_FORWARD, {
          timeZone: "Europe/Warsaw",
          locale: "pl",
        }),
      ).toBe("29.03.2026, 03:30");
    });
  });
});
