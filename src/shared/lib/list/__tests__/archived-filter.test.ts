import { describe, expect, it } from "vitest";
import { readArchivedFilter } from "../archived-filter";

describe("readArchivedFilter", () => {
  it("shows the archive for archived=true", () => {
    expect(readArchivedFilter({ archived: "true", page: "2" })).toBe(true);
  });

  it.each([
    ["false", { archived: "false" }],
    ["a missing parameter", {}],
    ["an undefined parameter", { archived: undefined }],
    ["an empty parameter", { archived: "" }],
    ["1", { archived: "1" }],
    ["another case", { archived: "TRUE" }],
    ["spaces around it", { archived: " true " }],
    ["a boolean", { archived: true }],
    ["a list of one", { archived: ["true"] }],
    ["a repeated parameter", { archived: ["true", "true"] }],
    ["a condition", { archived: { not: null } }],
    ["another parameter", { search: "true" }],
    ["no input", undefined],
    ["null", null],
    ["a text instead of parameters", "archived=true"],
    ["a list instead of parameters", ["archived", "true"]],
  ])("shows active records for %s", (_what, input) => {
    expect(readArchivedFilter(input)).toBe(false);
  });
});
