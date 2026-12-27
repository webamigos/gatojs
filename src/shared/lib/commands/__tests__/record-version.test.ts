// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import {
  recordChangedOrNotFound,
  recordVersion,
  recordVersionSchema,
  unchangedSince,
} from "../record-version";

const CHANGED = {
  success: false,
  code: "core.record-changed",
  error: "core.record-changed",
};

const NOT_FOUND = {
  success: false,
  code: "core.record-not-found",
  error: "core.record-not-found",
};

const anyMoment = fc.date({
  min: new Date("0001-01-01T00:00:00.000Z"),
  max: new Date("9999-12-31T23:59:59.998Z"),
  noInvalidDate: true,
});

describe("recordVersion", () => {
  it("is the moment of the last change with milliseconds, in UTC", () => {
    expect(recordVersion(new Date("2026-03-01T10:00:00.123Z"))).toBe(
      "2026-03-01T10:00:00.123Z",
    );
    expect(recordVersion(new Date("2026-03-01T11:00:00.000+01:00"))).toBe(
      "2026-03-01T10:00:00.000Z",
    );
  });
});

describe("recordVersionSchema", () => {
  it.each(["2026-03-01T10:00:00.123Z", "2026-03-01T10:00:00.000Z"])(
    "accepts %s and leaves it as it is",
    (version) => {
      expect(recordVersionSchema.parse(version)).toBe(version);
    },
  );

  it.each([
    ["an empty text", ""],
    ["a date without a time", "2026-03-01"],
    ["a word", "yesterday"],
    ["null", null],
    ["a missing value", undefined],
    ["a time without milliseconds", "2026-03-01T10:00:00Z"],
    ["a time with microseconds", "2026-03-01T10:00:00.123456Z"],
    ["a time without a zone", "2026-03-01T10:00:00.123"],
    ["a month that does not exist", "2026-13-01T10:00:00.123Z"],
    ["a day that does not exist", "2026-02-30T10:00:00.123Z"],
    ["text around the version", " 2026-03-01T10:00:00.123Z "],
    ["a number", 1772359200123],
    ["a Date", new Date("2026-03-01T10:00:00.123Z")],
  ])("refuses %s", (_name, version) => {
    expect(recordVersionSchema.safeParse(version).success).toBe(false);
  });
});

describe("unchangedSince", () => {
  it("covers exactly the millisecond of the version", () => {
    expect(unchangedSince("2026-03-01T10:00:00.123Z")).toEqual({
      updatedAt: {
        gte: new Date("2026-03-01T10:00:00.123Z"),
        lt: new Date("2026-03-01T10:00:00.124Z"),
      },
    });
  });

  it("goes into the next second at the last millisecond", () => {
    expect(unchangedSince("2026-12-31T23:59:59.999Z")).toEqual({
      updatedAt: {
        gte: new Date("2026-12-31T23:59:59.999Z"),
        lt: new Date("2027-01-01T00:00:00.000Z"),
      },
    });
  });
});

describe("a version of any moment", () => {
  test.prop([anyMoment])(
    "is accepted by the schema and leads back to the same moment",
    (moment) => {
      const version = recordVersion(moment);

      expect(recordVersionSchema.parse(version)).toBe(version);
      expect(unchangedSince(version).updatedAt.gte).toEqual(moment);
    },
  );

  test.prop([anyMoment, anyMoment])(
    "is the same only for the same moment",
    (first, second) => {
      expect(recordVersion(first) === recordVersion(second)).toBe(
        first.getTime() === second.getTime(),
      );
    },
  );
});

describe("recordChangedOrNotFound", () => {
  it.each([
    [1, CHANGED],
    [2, CHANGED],
    [0, NOT_FOUND],
  ])("with %i records left answers %j", async (left, answer) => {
    expect(await recordChangedOrNotFound(async () => left)).toEqual(answer);
  });

  it("looks for the record once", async () => {
    const count = vi.fn(async () => 1);

    await recordChangedOrNotFound(count);

    expect(count).toHaveBeenCalledTimes(1);
  });

  it("does not turn a failing database into an answer about the record", async () => {
    await expect(
      recordChangedOrNotFound(async () => {
        throw new Error("the database is gone");
      }),
    ).rejects.toThrow("the database is gone");
  });
});
