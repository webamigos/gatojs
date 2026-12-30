import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { readOptionsQuery } from "../read-options-query";

const LETTERS_200 = "a".repeat(200);
const LETTERS_201 = "a".repeat(201);

function readFrom(search: string) {
  return readOptionsQuery(new Request(`http://localhost/api/x${search}`));
}

describe("readOptionsQuery", () => {
  it.each([
    ["a text with spaces around it", "?query=%20ann%20", "ann"],
    ["a percent sign", "?query=50%25", "50%"],
    ["200 letters", `?query=${LETTERS_200}`, LETTERS_200],
  ])("reads %s", (_label, search, expected) => {
    expect(readFrom(search)).toBe(expected);
  });

  it.each([
    ["no parameter", ""],
    ["an empty text", "?query="],
    ["only a space", "?query=%20"],
    ["201 letters", `?query=${LETTERS_201}`],
    ["a null character", "?query=a%00b"],
    ["another parameter", "?search=ann"],
  ])("searches for nothing with %s", (_label, search) => {
    expect(readFrom(search)).toBeUndefined();
  });

  test.prop([fc.string({ unit: "binary", maxLength: 220 })])(
    "gives nothing or a trimmed text of 1 to 200 characters that reads back as itself",
    (text) => {
      const query = readFrom(`?${new URLSearchParams({ query: text })}`);

      fc.pre(query !== undefined);
      expect(query).toBe(text.trim());
      expect(query.length).toBeGreaterThan(0);
      expect(query.length).toBeLessThanOrEqual(200);
      expect(query).not.toContain("\u0000");
      expect(readFrom(`?${new URLSearchParams({ query })}`)).toBe(query);
    },
  );
});
