import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { timezoneOptions, utcOffsetLabel } from "../timezone-options";

const WINTER = new Date("2026-01-15T12:00:00Z");
const SUMMER = new Date("2026-07-15T12:00:00Z");
const ALL_ZONES = Intl.supportedValuesOf("timeZone");
const OFFSET = /^UTC[+-]\d{2}:\d{2}$/;

describe("utcOffsetLabel", () => {
  it.each([
    ["Europe/Warsaw", WINTER, "UTC+01:00"],
    ["Europe/Warsaw", SUMMER, "UTC+02:00"],
    ["America/New_York", WINTER, "UTC-05:00"],
    ["America/New_York", SUMMER, "UTC-04:00"],
    ["Asia/Kathmandu", WINTER, "UTC+05:45"],
    ["Asia/Kolkata", WINTER, "UTC+05:30"],
    ["America/St_Johns", WINTER, "UTC-03:30"],
    ["America/Los_Angeles", WINTER, "UTC-08:00"],
    ["Pacific/Kiritimati", WINTER, "UTC+14:00"],
    ["Pacific/Pago_Pago", WINTER, "UTC-11:00"],
    ["UTC", WINTER, "UTC+00:00"],
    ["Europe/London", WINTER, "UTC+00:00"],
    ["Europe/London", SUMMER, "UTC+01:00"],
  ])("%s on %s is %s", (zone, now, expected) => {
    expect(utcOffsetLabel(zone, now)).toBe(expected);
  });
});

describe("utcOffsetLabel with a runtime that names the zone GMT", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps a bare GMT zone name to UTC+00:00", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts").mockReturnValue([
      { type: "timeZoneName", value: "GMT" },
    ]);

    expect(utcOffsetLabel("Europe/London", WINTER)).toBe("UTC+00:00");
  });

  it("maps a GMT offset name to the UTC offset", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts").mockReturnValue([
      { type: "timeZoneName", value: "GMT-03:30" },
    ]);

    expect(utcOffsetLabel("America/St_Johns", WINTER)).toBe("UTC-03:30");
  });
});

describe("timezoneOptions", () => {
  it("puts UTC first once, then the given zones in their order with offset labels", () => {
    expect(
      timezoneOptions(WINTER, ["Europe/Warsaw", "UTC", "America/New_York"]),
    ).toEqual([
      { value: "UTC", offset: "UTC+00:00", label: "(UTC+00:00) UTC" },
      {
        value: "Europe/Warsaw",
        offset: "UTC+01:00",
        label: "(UTC+01:00) Europe/Warsaw",
      },
      {
        value: "America/New_York",
        offset: "UTC-05:00",
        label: "(UTC-05:00) America/New_York",
      },
    ]);
  });

  it("adds UTC even when the given zones do not contain it", () => {
    expect(timezoneOptions(SUMMER, ["Europe/Warsaw"])).toEqual([
      { value: "UTC", offset: "UTC+00:00", label: "(UTC+00:00) UTC" },
      {
        value: "Europe/Warsaw",
        offset: "UTC+02:00",
        label: "(UTC+02:00) Europe/Warsaw",
      },
    ]);
  });

  it("with no zones gives only UTC", () => {
    expect(timezoneOptions(WINTER, [])).toEqual([
      { value: "UTC", offset: "UTC+00:00", label: "(UTC+00:00) UTC" },
    ]);
  });

  it("keeps UTC once when it is the only given zone", () => {
    expect(timezoneOptions(WINTER, ["UTC"])).toEqual([
      { value: "UTC", offset: "UTC+00:00", label: "(UTC+00:00) UTC" },
    ]);
  });

  it("by default lists the zones the runtime supports, starting with UTC", () => {
    const options = timezoneOptions(WINTER);

    expect(options[0]).toEqual({
      value: "UTC",
      offset: "UTC+00:00",
      label: "(UTC+00:00) UTC",
    });
    expect(options).toContainEqual({
      value: "Europe/Warsaw",
      offset: "UTC+01:00",
      label: "(UTC+01:00) Europe/Warsaw",
    });
    expect(options).toContainEqual({
      value: "America/New_York",
      offset: "UTC-05:00",
      label: "(UTC-05:00) America/New_York",
    });
    expect(options.filter((option) => option.value === "UTC")).toHaveLength(1);
    expect(options.length).toBeGreaterThan(300);
  });

  test.prop([
    fc.subarray(ALL_ZONES, { maxLength: 40 }),
    fc.boolean(),
    fc.date({
      min: new Date("2000-01-01T00:00:00Z"),
      max: new Date("2040-12-31T00:00:00Z"),
      noInvalidDate: true,
    }),
  ])(
    "for any supported zones the list starts with UTC, has no duplicates and every offset is UTC±HH:MM",
    (subset, withUtc, now) => {
      const zones = withUtc ? [...subset, "UTC"] : subset;

      const options = timezoneOptions(now, zones);
      const values = options.map((option) => option.value);

      expect(values[0]).toBe("UTC");
      expect(new Set(values).size).toBe(values.length);
      expect(values.slice(1)).toEqual(zones.filter((zone) => zone !== "UTC"));
      for (const option of options) {
        expect(option.offset).toMatch(OFFSET);
        expect(option.label).toBe(`(${option.offset}) ${option.value}`);
      }
    },
  );
});
