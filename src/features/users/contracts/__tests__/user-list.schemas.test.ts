import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  USER_LIST_SORT_COLUMNS,
  readUserListFilters,
} from "../user-list.schemas";

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  sortBy: "createdAt",
  sortDir: "desc",
  search: undefined,
  status: undefined,
};

describe("readUserListFilters", () => {
  it.each([
    ["an empty object", {}],
    ["null", null],
    ["undefined", undefined],
    ["a text", "suspended"],
    ["a number", 42],
    ["an array", ["suspended"]],
  ])("reads %s as the newest accounts first, 50 on a page", (_name, input) => {
    expect(readUserListFilters(input)).toEqual(DEFAULTS);
  });

  it("reads every valid parameter and drops the unknown ones", () => {
    expect(
      readUserListFilters({
        page: "3",
        pageSize: "25",
        sortBy: "organizationRole",
        sortDir: "desc",
        search: "  jan ",
        status: "suspended",
        organizationId: "org-b",
        banned: "true",
      }),
    ).toEqual({
      page: 3,
      pageSize: 25,
      sortBy: "organizationRole",
      sortDir: "desc",
      search: "jan",
      status: "suspended",
    });
  });

  it.each([
    ["active", "active"],
    ["another case", "SUSPENDED"],
    ["spaces around", " suspended "],
    ["an empty text", ""],
    ["a repeated parameter", ["suspended"]],
    ["a repeated parameter with two values", ["suspended", "suspended"]],
    ["an object", { not: "suspended" }],
    ["a boolean", true],
    ["null", null],
  ])("reads the status %s as all accounts", (_name, status) => {
    expect(readUserListFilters({ status })).toEqual(DEFAULTS);
  });

  it("keeps the status next to an invalid parameter", () => {
    expect(
      readUserListFilters({ status: "suspended", page: "0", sortBy: "id" }),
    ).toEqual({ ...DEFAULTS, status: "suspended" });
  });

  it("offers exactly the sortable columns of the list", () => {
    expect(USER_LIST_SORT_COLUMNS).toEqual([
      "name",
      "email",
      "role",
      "status",
      "createdAt",
      "organizationRole",
    ]);
  });

  it.each([
    ["name", "asc"],
    ["email", "asc"],
    ["role", "asc"],
    ["status", "asc"],
    ["createdAt", "desc"],
    ["organizationRole", "asc"],
  ])("sorts by %s %s when no direction is given", (sortBy, sortDir) => {
    expect(readUserListFilters({ sortBy })).toEqual({
      ...DEFAULTS,
      sortBy,
      sortDir,
    });
  });

  it.each([
    "banReason",
    "banExpires",
    "twoFactorEnabled",
    "emailVerified",
    "id",
    "suspended",
    "joinedAt",
    "members",
    "__proto__",
    "constructor",
    ["name"],
  ])("does not sort by %s", (sortBy) => {
    expect(readUserListFilters({ sortBy })).toEqual(DEFAULTS);
  });

  it("reads a search with a null character as no search", () => {
    expect(readUserListFilters({ search: "jan\u0000" })).toEqual(DEFAULTS);
  });

  const parameter = fc.oneof(
    fc.string(),
    fc.integer(),
    fc.constantFrom("suspended", "status", "asc", "desc", "2", "25", "\u0000"),
    fc.array(fc.string()),
    fc.constant(undefined),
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
          status: parameter,
        },
        { requiredKeys: [] },
      ),
    ),
  ])("any input gives filters that read back as themselves", (input) => {
    const filters = readUserListFilters(input);

    expect([undefined, "suspended"]).toContain(filters.status);
    expect(readUserListFilters(filters)).toEqual(filters);
  });
});
