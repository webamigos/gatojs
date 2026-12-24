import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  columnVisibilityCookie,
  parseColumnVisibility,
  readColumnVisibilityCookies,
} from "../column-visibility";

describe("columnVisibilityCookie", () => {
  it("writes the choice of one list for a year, for every path", () => {
    expect(columnVisibilityCookie("users", { email: false })).toBe(
      "data-table-columns-users=%7B%22email%22%3Afalse%7D; Path=/; Max-Age=31536000; SameSite=Lax",
    );
  });

  it("encodes a key that would break the cookie", () => {
    expect(columnVisibilityCookie("a;b c", {})).toBe(
      "data-table-columns-a%3Bb%20c=%7B%7D; Path=/; Max-Age=31536000; SameSite=Lax",
    );
  });
});

describe("parseColumnVisibility", () => {
  it("reads the hidden and the shown columns", () => {
    expect(parseColumnVisibility('{"email":false,"role":true}')).toEqual({
      email: false,
      role: true,
    });
  });

  it("reads a choice without columns as an empty choice", () => {
    expect(parseColumnVisibility("{}")).toEqual({});
  });

  it.each([
    [null],
    [undefined],
    [""],
    ["{"],
    ["null"],
    ["[]"],
    ["[true]"],
    ["1"],
    ["true"],
    ['"email"'],
    ['{"email":"no"}'],
    ['{"email":null}'],
    ['{"email":0}'],
    ['{"role":true,"email":"no"}'],
    ['{"email":{"role":false}}'],
  ])("refuses %j", (raw) => {
    expect(parseColumnVisibility(raw)).toBeNull();
  });
});

describe("readColumnVisibilityCookies", () => {
  it("returns the usable choices by list and ignores every other cookie", () => {
    expect(
      readColumnVisibilityCookies([
        { name: "data-table-columns-users", value: '{"email":false}' },
        { name: "NEXT_LOCALE", value: "en" },
        { name: "data-table-columns-members", value: "{" },
      ]),
    ).toEqual({ users: { email: false } });
  });

  it("returns nothing without cookies", () => {
    expect(readColumnVisibilityCookies([])).toEqual({});
  });

  it("keeps the choices of two lists apart", () => {
    expect(
      readColumnVisibilityCookies([
        { name: "data-table-columns-users", value: '{"email":false}' },
        { name: "data-table-columns-members", value: '{"role":false}' },
      ]),
    ).toEqual({ users: { email: false }, members: { role: false } });
  });

  it("decodes the key of the list", () => {
    expect(
      readColumnVisibilityCookies([
        { name: "data-table-columns-a%3Bb%20c", value: '{"email":false}' },
      ]),
    ).toEqual({ "a;b c": { email: false } });
  });

  it.each([
    ["with a broken encoding", "data-table-columns-%E0%A4%A"],
    ["with something before the prefix", "x-data-table-columns-users"],
    ["without a key", "data-table-columns-"],
  ])(
    "ignores a name %s and still reads the next cookie",
    (_label, brokenName) => {
      expect(
        readColumnVisibilityCookies([
          { name: brokenName, value: '{"email":false}' },
          { name: "data-table-columns-members", value: '{"role":false}' },
        ]),
      ).toEqual({ members: { role: false } });
    },
  );
});

describe("a written cookie in the next request", () => {
  const name = fc
    .string({ unit: "binary", minLength: 1 })
    .filter((text) => text !== "__proto__");

  test.prop([
    name,
    fc.dictionary(name, fc.boolean(), { noNullPrototype: true }),
  ])("gives the same choice for the same list", (storageKey, visibility) => {
    const [pair] = columnVisibilityCookie(storageKey, visibility).split(";");
    const request = new NextRequest("http://localhost/users", {
      headers: { cookie: `NEXT_LOCALE=en; ${pair}; other=1` },
    });

    const saved = readColumnVisibilityCookies(request.cookies.getAll());

    expect(Object.entries(saved)).toEqual([[storageKey, visibility]]);
  });
});
