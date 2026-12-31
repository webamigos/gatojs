import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readExportRequest } from "../contracts/export-request";

function read(search: string) {
  return readExportRequest(new URLSearchParams(search));
}

describe("the address of an export", () => {
  it("gives the format, the language and the filters", () => {
    expect(read("format=csv&locale=en&search=a&status=active")).toEqual({
      format: "csv",
      locale: "en",
      input: { search: "a", status: "active" },
    });
  });

  it("reads Excel and Polish, with no filters", () => {
    expect(read("locale=pl&format=xlsx")).toEqual({
      format: "xlsx",
      locale: "pl",
      input: {},
    });
  });

  it("does not take the page and its size for filters", () => {
    expect(
      read("format=csv&locale=en&page=3&pageSize=10&search=a")?.input,
    ).toEqual({ search: "a" });
  });

  it("drops only the exact names, also when they are repeated", () => {
    expect(
      read("format=csv&locale=en&page=1&page=2&pages=4&pagesize=5&formats=x")
        ?.input,
    ).toEqual({ pages: "4", pagesize: "5", formats: "x" });
  });

  it("makes an array of a repeated key, in the order of the address", () => {
    expect(
      read("format=csv&locale=en&status=new&search=a&status=paid&status=new")
        ?.input,
    ).toEqual({ status: ["new", "paid", "new"], search: "a" });
  });

  it("keeps an empty value and the letters of the search", () => {
    expect(
      read("format=csv&locale=en&search=%C5%81%C3%B3d%C5%BA+%26&city=")?.input,
    ).toEqual({ search: "Łódź &", city: "" });
  });

  it("reads a filter with the name of a property of every object", () => {
    expect(
      JSON.stringify(
        read("format=csv&locale=en&constructor=a&toString=b&toString=c")?.input,
      ),
    ).toBe('{"constructor":"a","toString":["b","c"]}');
  });

  it.each([
    ["no format", "locale=en&search=a"],
    ["an empty format", "format=&locale=en"],
    ["an unknown format", "format=pdf&locale=en"],
    ["a format in capitals", "format=CSV&locale=en"],
    ["the name of an object property as the format", "format=toString"],
    ["a language that the project does not have", "format=csv&locale=de"],
    ["an empty language", "format=csv&locale="],
    ["a language in capitals", "format=csv&locale=EN"],
  ])("is refused with %s", (_label, search) => {
    expect(read(search)).toBeNull();
  });

  test.prop([
    fc.string().filter((key) => {
      return !["format", "locale", "page", "pageSize", "__proto__"].includes(
        key,
      );
    }),
    fc.string({ unit: "binary" }),
  ])("gives back any other filter unchanged", (key, value) => {
    const params = new URLSearchParams([
      ["format", "xlsx"],
      ["locale", "en"],
      [key, value],
    ]);

    expect(Object.entries(readExportRequest(params)?.input ?? {})).toEqual([
      [key, value],
    ]);
  });
});
