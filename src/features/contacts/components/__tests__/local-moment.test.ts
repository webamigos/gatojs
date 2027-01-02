import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { localMoment, momentOf } from "../local-moment";

const WARSAW = "Europe/Warsaw";

describe("a day and a time in the time zone of the organization", () => {
  it.each([
    [WARSAW, "2027-03-01", "10:30", "2027-03-01T09:30:00.000Z"],
    [WARSAW, "2027-03-01", "00:00", "2027-02-28T23:00:00.000Z"],
    [WARSAW, "2027-03-01", "23:59", "2027-03-01T22:59:00.000Z"],
    [WARSAW, "2027-03-28", "01:30", "2027-03-28T00:30:00.000Z"],
    [WARSAW, "2027-03-28", "03:30", "2027-03-28T01:30:00.000Z"],
    [WARSAW, "2027-03-28", "12:00", "2027-03-28T10:00:00.000Z"],
    [WARSAW, "2027-10-31", "12:00", "2027-10-31T11:00:00.000Z"],
    ["America/New_York", "2027-02-28", "22:30", "2027-03-01T03:30:00.000Z"],
    ["Asia/Kolkata", "2027-03-01", "05:15", "2027-02-28T23:45:00.000Z"],
    ["UTC", "2027-03-01", "10:30", "2027-03-01T10:30:00.000Z"],
  ])("in %s: %s %s is %s and back", (timezone, day, time, moment) => {
    expect(momentOf({ day, time }, timezone)).toEqual(new Date(moment));
    expect(localMoment(new Date(moment), timezone)).toEqual({ day, time });
  });

  it("leave out the seconds", () => {
    expect(localMoment(new Date("2027-03-01T09:30:59.999Z"), WARSAW)).toEqual({
      day: "2027-03-01",
      time: "10:30",
    });
  });

  it.each([
    "24:00",
    "",
    "9:5",
    "9:05",
    "09:60",
    "09:5",
    "0905",
    "10:30:00",
    "a12:30",
    "112:30",
  ])("are no moment with the time '%s'", (time) => {
    expect(momentOf({ day: "2027-03-01", time }, WARSAW)).toBeNull();
  });

  test.prop([
    fc.constantFrom("2027-01-15", "2027-02-28", "2027-07-01", "2027-12-31"),
    fc.integer({ min: 0, max: 23 }),
    fc.integer({ min: 0, max: 59 }),
    fc.constantFrom(WARSAW, "America/New_York", "Asia/Kolkata", "UTC"),
  ])(
    "are the same after a way there and back",
    (day, hours, minutes, timezone) => {
      const time = [hours, minutes]
        .map((part) => String(part).padStart(2, "0"))
        .join(":");

      const moment = momentOf({ day, time }, timezone);

      expect(moment).not.toBeNull();
      expect(localMoment(moment!, timezone)).toEqual({ day, time });
    },
  );
});
