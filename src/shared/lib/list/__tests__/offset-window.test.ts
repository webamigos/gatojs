import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  offsetWindowFields,
  rowsOfWindow,
  toOffsetPage,
} from "../offset-window";

const windowSchema = z.object(offsetWindowFields);

describe("a window of a list", () => {
  it("is the first 50 rows when nothing is asked for", () => {
    expect(windowSchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it.each([
    { limit: 1, offset: 0 },
    { limit: 100, offset: 10_000 },
  ])("may be %j", (asked) => {
    expect(windowSchema.parse(asked)).toEqual(asked);
  });

  it.each([
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: "10" },
    { offset: -1 },
    { offset: 10_001 },
    { offset: 0.5 },
  ])("may not be %j", (asked) => {
    expect(windowSchema.safeParse(asked).success).toBe(false);
  });

  it("reads one row more than it shows", () => {
    expect(rowsOfWindow({ limit: 50, offset: 100 })).toEqual({
      take: 51,
      skip: 100,
    });
  });
});

describe("a page of the rows that were read", () => {
  it.each([
    ["no rows", [], { items: [], hasMore: false }],
    ["fewer rows", ["a"], { items: ["a"], hasMore: false }],
    ["as many rows", ["a", "b"], { items: ["a", "b"], hasMore: false }],
    ["one row more", ["a", "b", "c"], { items: ["a", "b"], hasMore: true }],
  ])("of two, with %s", (_label, rows, page) => {
    expect(toOffsetPage(rows, { limit: 2, offset: 0 })).toEqual(page);
  });

  test.prop([
    fc.array(fc.integer(), { maxLength: 30 }),
    fc.integer({ min: 1, max: 10 }),
  ])("shows every row once when the pages are read in turn", (all, limit) => {
    const shown: number[] = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore && offset <= all.length) {
      const { take, skip } = rowsOfWindow({ limit, offset });
      const page = toOffsetPage(all.slice(skip, skip + take), {
        limit,
        offset,
      });
      shown.push(...page.items);
      offset += limit;
      hasMore = page.hasMore;
    }

    expect(shown).toEqual(all);
  });
});
