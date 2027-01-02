import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readCompanyListFilters } from "../company-list.schemas";

const OWNER = "0190a000-0000-7000-8000-0000000000e1";

const GROUP = "0190a000-0000-7000-8000-0000000000a1";

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  sortBy: "name",
  sortDir: "asc",
  search: undefined,
  archived: false,
  ownerId: undefined,
  groupId: undefined,
};

describe("the filters of the list of companies", () => {
  it.each([undefined, null, {}, "page=2", []])(
    "are the defaults for %j",
    (input) => {
      expect(readCompanyListFilters(input)).toEqual(DEFAULTS);
    },
  );

  it("read every value of the address", () => {
    expect(
      readCompanyListFilters({
        page: "3",
        pageSize: "25",
        sortBy: "city",
        sortDir: "desc",
        search: " northwind ",
        archived: "true",
        ownerId: OWNER,
        groupId: GROUP,
      }),
    ).toEqual({
      page: 3,
      pageSize: 25,
      sortBy: "city",
      sortDir: "desc",
      search: "northwind",
      archived: true,
      ownerId: OWNER,
      groupId: GROUP,
    });
  });

  it.each([
    { sortBy: "emailDomain" },
    { sortBy: "owner" },
    { sortDir: "up" },
    { ownerId: "somebody" },
    { ownerId: "" },
    { ownerId: [OWNER, OWNER] },
    { ownerId: { not: null } },
    { groupId: "wholesale" },
    { groupId: "" },
    { groupId: [GROUP, GROUP] },
    { groupId: { not: null } },
    { archived: "1" },
    { archived: ["true"] },
    { page: "-1" },
    { pageSize: "7" },
    { search: "a\u0000b" },
  ])("leave out the wrong value %j", (input) => {
    expect(readCompanyListFilters(input)).toEqual(DEFAULTS);
  });

  it("sort by the city from A when no direction is given", () => {
    expect(readCompanyListFilters({ sortBy: "city" })).toEqual({
      ...DEFAULTS,
      sortBy: "city",
    });
  });

  test.prop([fc.anything()])("never fail on an input", (input) => {
    const { sortBy, sortDir } = readCompanyListFilters(input);

    expect(["name", "city"]).toContain(sortBy);
    expect(["asc", "desc"]).toContain(sortDir);
  });
});
