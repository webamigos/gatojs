import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readPriceFilters, readPriceListFilters } from "../price-list.schemas";

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  sortBy: "name",
  sortDir: "asc",
  search: undefined,
};
const ADDRESS = {
  page: "3",
  pageSize: "25",
  sortBy: "name",
  sortDir: "desc",
  search: " spring ",
};
const READ = {
  page: 3,
  pageSize: 25,
  sortBy: "name",
  sortDir: "desc",
  search: "spring",
};

const WRONG = [
  undefined,
  null,
  "missing",
  {},
  { sortBy: "currency" },
  { sortDir: "up" },
  { page: "0" },
  { pageSize: "7" },
  { search: "a\u0000b" },
];

describe("the filters of the list of price lists", () => {
  it.each([...WRONG, { archived: "1" }, { archived: ["true"] }])(
    "are the defaults for %j",
    (input) => {
      expect(readPriceListFilters(input)).toStrictEqual({
        ...DEFAULTS,
        archived: false,
      });
    },
  );

  it("read every value of the address", () => {
    expect(
      readPriceListFilters({ ...ADDRESS, archived: "true" }),
    ).toStrictEqual({ ...READ, archived: true });
  });

  test.prop([fc.anything()])("never fail on an input", (input) => {
    expect(readPriceListFilters(input).sortBy).toBe("name");
  });
});

describe("the filters of the prices of a list", () => {
  it.each([
    ...WRONG,
    { missing: "1" },
    { missing: "false" },
    { missing: true },
    { missing: ["true"] },
  ])("are the defaults for %j", (input) => {
    expect(readPriceFilters(input)).toStrictEqual({
      ...DEFAULTS,
      missing: false,
    });
  });

  it("read every value of the address", () => {
    expect(readPriceFilters({ ...ADDRESS, missing: "true" })).toStrictEqual({
      ...READ,
      missing: true,
    });
  });

  test.prop([fc.anything()])("never fail on an input", (input) => {
    expect(readPriceFilters(input).sortBy).toBe("name");
  });
});
