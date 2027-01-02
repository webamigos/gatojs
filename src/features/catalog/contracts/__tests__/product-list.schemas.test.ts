import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readProductListFilters } from "../product-list.schemas";

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  sortBy: "name",
  sortDir: "asc",
  search: undefined,
  archived: false,
};

describe("the filters of the list of products", () => {
  it.each([
    undefined,
    null,
    {},
    { sortBy: "code" },
    { sortDir: "up" },
    { archived: "1" },
    { page: "-1" },
    { search: "a\u0000b" },
  ])("are the defaults for %j", (input) => {
    expect(readProductListFilters(input)).toEqual(DEFAULTS);
  });

  it("read every value of the address", () => {
    expect(
      readProductListFilters({
        page: "3",
        pageSize: "25",
        sortBy: "name",
        sortDir: "desc",
        search: " cable ",
        archived: "true",
      }),
    ).toEqual({
      page: 3,
      pageSize: 25,
      sortBy: "name",
      sortDir: "desc",
      search: "cable",
      archived: true,
    });
  });

  test.prop([fc.anything()])("never fail on an input", (input) => {
    expect(readProductListFilters(input).sortBy).toBe("name");
  });
});
