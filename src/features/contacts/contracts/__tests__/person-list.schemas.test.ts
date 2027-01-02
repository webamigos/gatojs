import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readPersonListFilters } from "../person-list.schemas";

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  sortBy: "name",
  sortDir: "asc",
  search: undefined,
  archived: false,
};

describe("the filters of the list of people", () => {
  it.each([undefined, null, {}, "page=2", []])(
    "are the defaults for %j",
    (input) => {
      expect(readPersonListFilters(input)).toEqual(DEFAULTS);
    },
  );

  it("read every value of the address", () => {
    expect(
      readPersonListFilters({
        page: "3",
        pageSize: "25",
        sortBy: "name",
        sortDir: "desc",
        search: " nowak ",
        archived: "true",
      }),
    ).toEqual({
      page: 3,
      pageSize: 25,
      sortBy: "name",
      sortDir: "desc",
      search: "nowak",
      archived: true,
    });
  });

  it.each([
    { sortBy: "email" },
    { sortBy: "erasedAt" },
    { sortDir: "up" },
    { archived: "1" },
    { page: "-1" },
    { pageSize: "7" },
    { search: "a\u0000b" },
  ])("leave out the wrong value %j", (input) => {
    expect(readPersonListFilters(input)).toEqual(DEFAULTS);
  });

  test.prop([fc.anything()])("never fail on an input", (input) => {
    expect(readPersonListFilters(input)).toMatchObject({ sortBy: "name" });
  });
});
