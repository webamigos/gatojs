import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readInquiryListFilters } from "../inquiry-list.schemas";

const OLGA = "0190a000-0000-7000-8000-0000000000a1";
const FORM = "0190a000-0000-7000-8000-0000000000f1";

const NO_FILTERS = {
  page: 1,
  pageSize: 50,
  sortBy: "createdAt",
  sortDir: "asc",
  search: undefined,
  status: undefined,
  ownerId: undefined,
  formId: undefined,
};

describe("the filters of the list of inquiries", () => {
  it.each([[undefined], [null], ["status=new"], [{}], [[]]])(
    "are none for %j, and the oldest inquiry is first",
    (input) => {
      expect(readInquiryListFilters(input)).toStrictEqual(NO_FILTERS);
    },
  );

  it("are read from the address of the page", () => {
    expect(
      readInquiryListFilters({
        page: "3",
        pageSize: "25",
        sortBy: "createdAt",
        sortDir: "desc",
        search: " anna ",
        status: "done",
        ownerId: OLGA,
        formId: FORM,
        organizationId: "another",
      }),
    ).toStrictEqual({
      page: 3,
      pageSize: 25,
      sortBy: "createdAt",
      sortDir: "desc",
      search: "anna",
      status: "done",
      ownerId: OLGA,
      formId: FORM,
    });
  });

  it.each(["new", "in_progress", "done", "spam", "all"])(
    "know the status %s",
    (status) => {
      expect(readInquiryListFilters({ status })).toStrictEqual({
        ...NO_FILTERS,
        status,
      });
    },
  );

  it.each([
    ["an unknown status", { status: "deleted" }],
    ["a status in capital letters", { status: "SPAM" }],
    ["an empty status", { status: "" }],
    ["a repeated status", { status: ["spam", "done"] }],
    ["a name from an object", { status: "constructor" }],
    ["a person without a right id", { ownerId: "olga" }],
    ["a repeated person", { ownerId: [OLGA] }],
    ["a form without a right id", { formId: "1" }],
    ["a repeated form", { formId: [FORM] }],
    ["a column that is not for sorting", { sortBy: "email" }],
    ["an unknown direction", { sortDir: "down" }],
    ["a page before the first", { page: "0" }],
    ["a size that is not offered", { pageSize: "1000" }],
    ["a search of spaces", { search: "  " }],
  ])("do not change for %s", (_label, input) => {
    expect(readInquiryListFilters(input)).toStrictEqual(NO_FILTERS);
  });

  test.prop([
    fc.record(
      {
        page: fc.anything(),
        sortDir: fc.oneof(fc.constantFrom("asc", "desc"), fc.anything()),
        search: fc.oneof(fc.string(), fc.anything()),
        status: fc.oneof(
          fc.constantFrom("new", "in_progress", "done", "spam", "all"),
          fc.anything(),
        ),
        ownerId: fc.oneof(fc.uuid(), fc.anything()),
        formId: fc.oneof(fc.uuid(), fc.anything()),
      },
      { requiredKeys: [] },
    ),
  ])("never fail, and do not change after a second reading", (input) => {
    const once = readInquiryListFilters(input);

    expect(readInquiryListFilters(once)).toStrictEqual(once);
  });
});
