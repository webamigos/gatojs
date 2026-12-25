import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { searchParamsQuery } from "../services/search-params-query";

describe("the query of a page", () => {
  it.each([
    ["nothing", {}, ""],
    ["one value", { client_id: "client-1" }, "client_id=client-1"],
    ["an empty value", { state: "" }, "state="],
    [
      "a parameter without a value",
      { state: undefined, scope: "a" },
      "scope=a",
    ],
    [
      "several values in their order",
      { resource: ["b", "a"], sig: "x" },
      "resource=b&resource=a&sig=x",
    ],
    [
      "characters that need an escape",
      { sig: "a+b/c=", scope: "mcp:read offline_access" },
      "sig=a%2Bb%2Fc%3D&scope=mcp%3Aread+offline_access",
    ],
  ])("is written again from %s", (_label, searchParams, query) => {
    expect(searchParamsQuery(searchParams)).toBe(query);
  });

  test.prop([
    fc.uniqueArray(
      fc.tuple(
        fc.stringMatching(/^[a-z_]{1,10}$/),
        fc.array(fc.string({ unit: "binary" }), {
          minLength: 1,
          maxLength: 3,
        }),
      ),
      { selector: ([name]) => name },
    ),
  ])("keeps every value of every parameter", (parameters) => {
    const read = new URLSearchParams(
      searchParamsQuery(Object.fromEntries(parameters)),
    );

    expect(parameters.map(([name]) => [name, read.getAll(name)])).toEqual(
      parameters.map(([name, values]) => [
        name,
        values.map((value) => value.toWellFormed()),
      ]),
    );
  });
});
