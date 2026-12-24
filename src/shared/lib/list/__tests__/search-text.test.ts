import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { containsText } from "../search-text";

describe("containsText", () => {
  it.each([
    ["jan", "jan"],
    ["Łukasz O'Neil", "Łukasz O'Neil"],
    ["jan_k", "jan\\_k"],
    ["50%", "50\\%"],
    ["\\", "\\\\"],
    ["\\%", "\\\\\\%"],
    ["a_b_c%d%", "a\\_b\\_c\\%d\\%"],
  ])("escapes the wildcards in %j", (search, contains) => {
    expect(containsText(search)).toEqual({ contains, mode: "insensitive" });
  });

  test.prop([
    fc.string({ unit: fc.constantFrom("a", "Ł", " ", "%", "_", "\\") }),
  ])("leaves no bare wildcard and loses no character", (search) => {
    const { contains } = containsText(search);

    expect(contains).toMatch(/^(?:[^\\%_]|\\[\\%_])*$/);
    expect(contains.replace(/\\([\\%_])/g, "$1")).toBe(search);
  });
});
