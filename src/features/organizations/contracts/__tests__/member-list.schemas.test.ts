import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { readMemberListFilters } from "../member-list.schemas";

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  sortBy: "joinedAt",
  sortDir: "asc",
  search: undefined,
  status: undefined,
};

describe("readMemberListFilters", () => {
  it.each([
    ["an empty object", {}],
    ["null", null],
    ["undefined", undefined],
    ["a text", "suspended"],
    ["a number", 42],
    ["an array", ["suspended"]],
  ])("reads %s as the longest members first, 50 on a page", (_name, input) => {
    expect(readMemberListFilters(input)).toEqual(DEFAULTS);
  });

  it("reads every valid parameter and drops the unknown ones", () => {
    expect(
      readMemberListFilters({
        page: "3",
        pageSize: "25",
        sortBy: "email",
        sortDir: "desc",
        search: "  jan ",
        status: "suspended",
        organizationId: "org-2",
        userId: "user-2",
      }),
    ).toEqual({
      page: 3,
      pageSize: 25,
      sortBy: "email",
      sortDir: "desc",
      search: "jan",
      status: "suspended",
    });
  });

  it.each(["name", "email", "role", "status", "joinedAt"])(
    "sorts by %s ascending when no direction is given",
    (sortBy) => {
      expect(readMemberListFilters({ sortBy })).toEqual({
        ...DEFAULTS,
        sortBy,
      });
    },
  );

  it("sorts by the join date descending when asked", () => {
    expect(
      readMemberListFilters({ sortBy: "joinedAt", sortDir: "desc" }),
    ).toEqual({ ...DEFAULTS, sortDir: "desc" });
  });

  it.each([
    ["createdAt"],
    ["organizationRole"],
    ["suspended"],
    ["banReason"],
    ["banExpires"],
    ["id"],
    ["userId"],
    ["organizationId"],
    ["__proto__"],
    ["constructor"],
    [["name"]],
  ])("does not sort by %j", (sortBy) => {
    expect(readMemberListFilters({ sortBy })).toEqual(DEFAULTS);
  });

  it.each([
    ["active", "active"],
    ["another case", "SUSPENDED"],
    ["spaces around", " suspended "],
    ["an empty text", ""],
    ["a repeated parameter", ["suspended"]],
    ["an object", { not: "suspended" }],
    ["a boolean", true],
    ["null", null],
  ])("reads the status %s as all members", (_name, status) => {
    expect(readMemberListFilters({ status })).toEqual(DEFAULTS);
  });

  it("keeps the status next to invalid parameters", () => {
    expect(
      readMemberListFilters({ status: "suspended", page: "0", sortBy: "id" }),
    ).toEqual({ ...DEFAULTS, status: "suspended" });
  });

  it("reads a search with a null character as no search", () => {
    expect(readMemberListFilters({ search: "jan\u0000" })).toEqual(DEFAULTS);
  });

  const parameter = fc.oneof(
    fc.anything(),
    fc.string(),
    fc.constantFrom("suspended", "status", "asc", "desc", "2", "25", "\u0000"),
  );

  test.prop([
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
  ])("gives only listed values for any input", (input) => {
    const filters = readMemberListFilters(input);

    expect(Object.keys(filters).toSorted()).toEqual([
      "page",
      "pageSize",
      "search",
      "sortBy",
      "sortDir",
      "status",
    ]);
    expect(["name", "email", "role", "status", "joinedAt"]).toContain(
      filters.sortBy,
    );
    expect(["asc", "desc"]).toContain(filters.sortDir);
    expect([25, 50, 100]).toContain(filters.pageSize);
    expect([undefined, "suspended"]).toContain(filters.status);
  });
});
