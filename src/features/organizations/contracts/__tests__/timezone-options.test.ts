import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cachedTimezoneOptions,
  timezoneOptions,
  utcOffsetLabel,
} from "../timezone-options";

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

function offsetOf(zone: string, now: string): string | undefined {
  return cachedTimezoneOptions(new Date(now)).find(
    ({ value }) => value === zone,
  )?.offset;
}

describe("cachedTimezoneOptions", () => {
  it("lists the zones the runtime supports, starting with UTC", () => {
    const options = cachedTimezoneOptions(WINTER);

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
    expect(options.length).toBeGreaterThan(300);
  });

  it.each([
    ["first", "2026-05-04T10:00:00.000Z", "2026-05-04T10:29:59.999Z"],
    ["second", "2026-05-04T10:30:00.000Z", "2026-05-04T10:59:59.999Z"],
  ])(
    "gives the same array from start to end of the %s half hour",
    (_half, start, end) => {
      expect(cachedTimezoneOptions(new Date(end))).toBe(
        cachedTimezoneOptions(new Date(start)),
      );
    },
  );

  it("follows the change to summer time at a full hour", () => {
    expect(offsetOf("Europe/Warsaw", "2026-03-29T00:59:59Z")).toBe("UTC+01:00");
    expect(offsetOf("Europe/Warsaw", "2026-03-29T01:00:00Z")).toBe("UTC+02:00");
  });

  it.each([
    [
      "Australia/Adelaide",
      "2026-04-04T16:29:59Z",
      "UTC+10:30",
      "2026-04-04T16:30:00Z",
      "UTC+09:30",
    ],
    [
      "Australia/Lord_Howe",
      "2026-10-03T15:29:59Z",
      "UTC+10:30",
      "2026-10-03T15:30:00Z",
      "UTC+11:00",
    ],
  ])(
    "follows the change of %s in the middle of a UTC hour",
    (zone, before, offsetBefore, after, offsetAfter) => {
      expect(offsetOf(zone, before)).toBe(offsetBefore);
      expect(offsetOf(zone, after)).toBe(offsetAfter);
    },
  );

  it("is right for an earlier moment asked after a later one", () => {
    expect(offsetOf("Europe/Warsaw", "2026-03-29T01:00:00Z")).toBe("UTC+02:00");
    expect(offsetOf("Europe/Warsaw", "2026-03-29T00:59:59Z")).toBe("UTC+01:00");
    expect(offsetOf("Europe/Warsaw", "2026-03-29T01:00:00Z")).toBe("UTC+02:00");
  });

  it("does not repeat the list of the same half hour of another day", () => {
    expect(offsetOf("Europe/Warsaw", "2026-03-28T12:00:00Z")).toBe("UTC+01:00");
    expect(offsetOf("Europe/Warsaw", "2026-03-29T12:00:00Z")).toBe("UTC+02:00");
  });

  it("a caller that writes to the list does not change what the next one gets", () => {
    const now = new Date("2026-06-01T08:00:00Z");
    const options = cachedTimezoneOptions(now);

    Reflect.set(options, 0, { value: "X", offset: "X", label: "X" });
    Reflect.set(options, "length", 1);

    const next = cachedTimezoneOptions(now);
    expect(next[0]).toEqual({
      value: "UTC",
      offset: "UTC+00:00",
      label: "(UTC+00:00) UTC",
    });
    expect(next.length).toBeGreaterThan(300);
  });
});
