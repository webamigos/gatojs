import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { ParsedImportedChange } from "../../contracts/imported-change.schemas";
import { datedChanges } from "../dated-changes";

function changeAt(iso: string, to = "approved"): ParsedImportedChange {
  return { from: null, to, at: new Date(iso), author: null };
}

function storedIsoDates(changes: ParsedImportedChange[]): string[] {
  return datedChanges(changes).map((change) => change.storedAt.toISOString());
}

describe("datedChanges", () => {
  it("returns nothing for no changes", () => {
    expect(datedChanges([])).toEqual([]);
  });

  it("keeps the date of the first change", () => {
    expect(storedIsoDates([changeAt("2020-01-02T00:00:00.000Z")])).toEqual([
      "2020-01-02T00:00:00.000Z",
    ]);
  });

  it("keeps the date of the first change even when it is the earliest allowed", () => {
    expect(storedIsoDates([changeAt("1900-01-01T00:00:00.000Z")])).toEqual([
      "1900-01-01T00:00:00.000Z",
    ]);
  });

  it("moves each change with an equal date one millisecond after the previous one", () => {
    expect(
      storedIsoDates([
        changeAt("2020-01-02T00:00:00.000Z"),
        changeAt("2020-01-02T00:00:00.000Z"),
        changeAt("2020-01-02T00:00:00.000Z"),
      ]),
    ).toEqual([
      "2020-01-02T00:00:00.000Z",
      "2020-01-02T00:00:00.001Z",
      "2020-01-02T00:00:00.002Z",
    ]);
  });

  it("keeps a later date unchanged", () => {
    expect(
      storedIsoDates([
        changeAt("2020-01-02T00:00:00.000Z"),
        changeAt("2020-01-03T10:00:00.000Z"),
      ]),
    ).toEqual(["2020-01-02T00:00:00.000Z", "2020-01-03T10:00:00.000Z"]);
  });

  it("keeps a date only one millisecond later unchanged", () => {
    expect(
      storedIsoDates([
        changeAt("2020-01-02T00:00:00.000Z"),
        changeAt("2020-01-02T00:00:00.001Z"),
      ]),
    ).toEqual(["2020-01-02T00:00:00.000Z", "2020-01-02T00:00:00.001Z"]);
  });

  it("moves an earlier date after a later one to one millisecond after the previous stored date", () => {
    expect(
      storedIsoDates([
        changeAt("2020-01-05T00:00:00.000Z"),
        changeAt("2020-01-02T00:00:00.000Z"),
        changeAt("2020-01-04T00:00:00.000Z"),
      ]),
    ).toEqual([
      "2020-01-05T00:00:00.000Z",
      "2020-01-05T00:00:00.001Z",
      "2020-01-05T00:00:00.002Z",
    ]);
  });

  it("keeps a later date after a run of moved ones", () => {
    expect(
      storedIsoDates([
        changeAt("2020-01-02T00:00:00.000Z"),
        changeAt("2020-01-02T00:00:00.000Z"),
        changeAt("2020-01-02T00:00:00.001Z"),
        changeAt("2020-01-02T00:00:00.005Z"),
      ]),
    ).toEqual([
      "2020-01-02T00:00:00.000Z",
      "2020-01-02T00:00:00.001Z",
      "2020-01-02T00:00:00.002Z",
      "2020-01-02T00:00:00.005Z",
    ]);
  });

  it("keeps every other field of a change and the given order", () => {
    const result = datedChanges([
      {
        from: null,
        to: "submitted",
        at: new Date("2020-01-02T00:00:00.000Z"),
        author: "A. Jones",
      },
      {
        from: "submitted",
        to: "approved",
        transition: "approve",
        reason: "fine",
        at: new Date("2020-01-02T00:00:00.000Z"),
        author: null,
      },
    ]);

    expect(result).toEqual([
      {
        from: null,
        to: "submitted",
        at: new Date("2020-01-02T00:00:00.000Z"),
        author: "A. Jones",
        storedAt: new Date("2020-01-02T00:00:00.000Z"),
      },
      {
        from: "submitted",
        to: "approved",
        transition: "approve",
        reason: "fine",
        at: new Date("2020-01-02T00:00:00.000Z"),
        author: null,
        storedAt: new Date("2020-01-02T00:00:00.001Z"),
      },
    ]);
  });

  it("does not change the given dates", () => {
    const changes = [
      changeAt("2020-01-05T00:00:00.000Z"),
      changeAt("2020-01-02T00:00:00.000Z"),
    ];

    datedChanges(changes);

    expect(changes.map((change) => change.at.toISOString())).toEqual([
      "2020-01-05T00:00:00.000Z",
      "2020-01-02T00:00:00.000Z",
    ]);
  });
});

const validDate = fc.oneof(
  fc.date({
    min: new Date("1900-01-01T00:00:00.000Z"),
    max: new Date("2100-01-01T00:00:00.000Z"),
    noInvalidDate: true,
  }),
  fc.constantFrom(
    new Date("1900-01-01T00:00:00.000Z"),
    new Date("2020-01-02T00:00:00.000Z"),
    new Date("2020-01-02T00:00:00.001Z"),
    new Date("2020-01-02T00:00:00.002Z"),
  ),
);

describe("datedChanges for any valid dates in any order", () => {
  test.prop([fc.array(validDate, { minLength: 1, maxLength: 50 })])(
    "stores strictly increasing dates, never before the given one, and keeps a date after the previous stored one",
    (dates) => {
      const result = datedChanges(
        dates.map((at) => ({ from: null, to: "approved", at, author: null })),
      );

      expect(result).toHaveLength(dates.length);
      expect(result[0]?.storedAt.getTime()).toBe(dates[0]?.getTime());
      result.forEach((change, index) => {
        const given = dates[index] as Date;
        expect(change.at.getTime()).toBe(given.getTime());
        expect(change.storedAt.getTime()).toBeGreaterThanOrEqual(
          given.getTime(),
        );
        const previous = result[index - 1];
        if (previous === undefined) {
          return;
        }
        expect(change.storedAt.getTime()).toBeGreaterThan(
          previous.storedAt.getTime(),
        );
        if (given.getTime() > previous.storedAt.getTime()) {
          expect(change.storedAt.getTime()).toBe(given.getTime());
        }
      });
    },
  );
});
