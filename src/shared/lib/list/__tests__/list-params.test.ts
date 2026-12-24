import { describe, expect, expectTypeOf, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { z } from "zod";
import {
  readListParams,
  readPage,
  toRecord,
  valueOrUndefined,
  withoutUndefined,
} from "../list-params";

const SORT_COLUMNS = ["name", "email", "createdAt"] as const;

function read(input: unknown) {
  return readListParams(input, {
    sortColumns: SORT_COLUMNS,
    defaultSort: { sortBy: "createdAt", sortDir: "desc" },
  });
}

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  sortBy: "createdAt",
  sortDir: "desc",
  search: undefined,
};

describe("readListParams", () => {
  it.each([
    ["an empty object", {}],
    ["null", null],
    ["undefined", undefined],
    ["a text", "text"],
    ["a number", 42],
  ])("reads %s as the defaults", (_name, input) => {
    expect(read(input)).toEqual(DEFAULTS);
  });

  it("reads every valid parameter", () => {
    expect(
      read({
        page: "3",
        pageSize: "25",
        sortBy: "email",
        sortDir: "desc",
        search: "jan",
      }),
    ).toEqual({
      page: 3,
      pageSize: 25,
      sortBy: "email",
      sortDir: "desc",
      search: "jan",
    });
  });

  it("keeps the valid parameters next to an invalid one", () => {
    expect(
      read({ page: "abc", pageSize: "100", sortBy: "name", search: "jan" }),
    ).toEqual({
      page: 1,
      pageSize: 100,
      sortBy: "name",
      sortDir: "asc",
      search: "jan",
    });
  });

  it("does not pass on parameters it does not know", () => {
    expect(read({ banReason: "spam", organizationId: "other" })).toEqual(
      DEFAULTS,
    );
  });

  it.each([
    ["1", 1],
    ["3", 3],
    [3, 3],
    ["1000000", 1_000_000],
  ])("accepts the page %j", (page, expected) => {
    expect(read({ page }).page).toBe(expected);
  });

  it.each([
    ["0"],
    ["-1"],
    ["1.5"],
    ["abc"],
    [""],
    ["Infinity"],
    ["1000001"],
    [["2", "3"]],
    [["2"]],
    [{ page: "2" }],
    [null],
  ])("replaces the page %j with 1", (page) => {
    expect(read({ page }).page).toBe(1);
  });

  it.each([
    ["25", 25],
    ["50", 50],
    ["100", 100],
  ])("accepts the page size %j", (pageSize, expected) => {
    expect(read({ pageSize }).pageSize).toBe(expected);
  });

  it.each([
    ["10"],
    ["51"],
    ["5000"],
    ["0"],
    ["-25"],
    ["abc"],
    [["25", "100"]],
    [["25"]],
  ])("replaces the page size %j with 50", (pageSize) => {
    expect(read({ pageSize }).pageSize).toBe(50);
  });

  it.each([
    ["banReason"],
    ["__proto__"],
    ["constructor"],
    ["toString"],
    ["length"],
    ["0"],
    ["NAME"],
    [""],
    [["name"]],
    [["name", "email"]],
  ])("sorts by createdAt desc for the unknown column %j", (sortBy) => {
    expect(read({ sortBy })).toEqual(DEFAULTS);
  });

  it("sorts another column ascending when the direction is missing", () => {
    expect(read({ sortBy: "name" })).toMatchObject({
      sortBy: "name",
      sortDir: "asc",
    });
  });

  it("keeps the default direction for the default column", () => {
    expect(read({ sortBy: "createdAt" })).toMatchObject({
      sortBy: "createdAt",
      sortDir: "desc",
    });
  });

  it("uses the ascending default direction of a list that starts ascending", () => {
    const params = readListParams(
      {},
      {
        sortColumns: ["name", "joinedAt"],
        defaultSort: { sortBy: "joinedAt", sortDir: "asc" },
      },
    );

    expect(params).toEqual({
      page: 1,
      pageSize: 50,
      sortBy: "joinedAt",
      sortDir: "asc",
      search: undefined,
    });
  });

  it.each([["sideways"], ["ASC"], [""], [["asc", "desc"]], [["desc"]]])(
    "replaces the direction %j with the default of the column",
    (sortDir) => {
      expect(read({ sortBy: "name", sortDir }).sortDir).toBe("asc");
      expect(read({ sortBy: "createdAt", sortDir }).sortDir).toBe("desc");
    },
  );

  it("accepts both directions for a chosen column", () => {
    expect(read({ sortBy: "name", sortDir: "desc" }).sortDir).toBe("desc");
    expect(read({ sortBy: "name", sortDir: "asc" }).sortDir).toBe("asc");
    expect(read({ sortBy: "createdAt", sortDir: "asc" }).sortDir).toBe("asc");
  });

  it("applies a direction without a column to the default column", () => {
    expect(read({ sortDir: "asc" })).toMatchObject({
      sortBy: "createdAt",
      sortDir: "asc",
    });
  });

  it.each([
    ["  jan ", "jan"],
    ["jan kowalski", "jan kowalski"],
    ["%_\\", "%_\\"],
    ["a".repeat(200), "a".repeat(200)],
    [` ${"a".repeat(200)} `, "a".repeat(200)],
  ])("reads the search %j", (search, expected) => {
    expect(read({ search }).search).toBe(expected);
  });

  it.each([
    [""],
    ["   "],
    ["a".repeat(201)],
    [["jan", "ann"]],
    [["jan"]],
    [42],
    [null],
    [{ contains: "jan" }],
  ])("reads the search %j as no search", (search) => {
    expect(read({ search }).search).toBeUndefined();
  });

  it("reads a search with a null character, which Postgres refuses, as no search", () => {
    expect(read({ search: "jan\u0000" }).search).toBeUndefined();
  });

  const parameter = fc.oneof(
    fc.anything(),
    fc.string(),
    fc.integer().map(String),
    fc.constantFrom("name", "createdAt", "asc", "desc", "25", "100"),
  );

  test.prop([
    fc.oneof(
      fc.anything(),
      fc.record(
        {
          page: parameter,
          pageSize: parameter,
          sortBy: parameter,
          sortDir: parameter,
          search: parameter,
        },
        { requiredKeys: [] },
      ),
    ),
  ])("returns only allowed values for any input", (input) => {
    const params = read(input);

    expect(Number.isInteger(params.page)).toBe(true);
    expect(params.page).toBeGreaterThanOrEqual(1);
    expect(params.page).toBeLessThanOrEqual(1_000_000);
    expect([25, 50, 100]).toContain(params.pageSize);
    expect(["name", "email", "createdAt"]).toContain(params.sortBy);
    expect(["asc", "desc"]).toContain(params.sortDir);
    expect(params.search ?? "none").toMatch(/^\S(?:[^]{0,198}\S)?$/);
  });

  it("types the sort column as one of the listed columns", () => {
    expectTypeOf<ReturnType<typeof read>["sortBy"]>().toEqualTypeOf<
      "name" | "email" | "createdAt"
    >();
    expectTypeOf<ReturnType<typeof read>["pageSize"]>().toEqualTypeOf<
      25 | 50 | 100
    >();
  });
});

describe("readPage", () => {
  const options = { pageSizes: [10, 25], defaultPageSize: 25 } as const;

  it("uses the default size of the list that calls it", () => {
    expect(readPage({}, options)).toEqual({ page: 1, pageSize: 25 });
  });

  it("accepts a size only this list allows", () => {
    expect(readPage({ page: "2", pageSize: "10" }, options)).toEqual({
      page: 2,
      pageSize: 10,
    });
  });

  it("refuses a size only other lists allow", () => {
    expect(readPage({ pageSize: "50" }, options).pageSize).toBe(25);
  });
});

describe("list parameter helpers", () => {
  it("toRecord keeps an object and turns everything else into an empty one", () => {
    expect(toRecord({ page: "2" })).toEqual({ page: "2" });
    expect(toRecord(null)).toEqual({});
    expect(toRecord(undefined)).toEqual({});
    expect(toRecord("text")).toEqual({});
    expect(toRecord(42)).toEqual({});
  });

  it("valueOrUndefined returns the parsed value or undefined", () => {
    expect(valueOrUndefined(z.string().trim(), " a ")).toBe("a");
    expect(valueOrUndefined(z.string(), 42)).toBeUndefined();
  });

  it("withoutUndefined drops only undefined values", () => {
    expect(
      withoutUndefined({ a: undefined, b: null, c: 0, d: "", e: false }),
    ).toStrictEqual({ b: null, c: 0, d: "", e: false });
  });
});
