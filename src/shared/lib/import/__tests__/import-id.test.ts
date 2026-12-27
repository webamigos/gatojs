// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { importId } from "../import-id";

const ORG_A = "0190a000-0000-7000-8000-00000000a001";
const ORG_B = "0190a000-0000-7000-8000-00000000b001";
const REQUEST_17 = {
  source: "old-app",
  type: "request",
  id: "17",
  organizationId: ORG_A,
};
const VERSION_5_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const text = fc.string({ unit: "grapheme" });
const textWithSeparators = fc.string({
  unit: fc.constantFrom("a", "b", ":", ",", '"', "\\", "/", "|", "\u0000"),
  minLength: 1,
  maxLength: 6,
});
const parts = fc.tuple(
  textWithSeparators,
  textWithSeparators,
  textWithSeparators,
  textWithSeparators,
);

function idOf([source, organizationId, type, id]: string[]): string {
  return importId({ source, organizationId, type, id });
}

describe("importId", () => {
  // WHY: the ids come from uuid.uuid5 of Python 3 and uuid_generate_v5 of Postgres (uuid-ossp),
  // for the RFC 9562 URL namespace and the name ["old-app","<organization>","request","17"].
  it("gives the id that other UUID tools give for the same name", () => {
    expect(importId(REQUEST_17)).toBe("4290f81f-c5a2-5f3c-8fba-20164860726d");
  });

  it("gives the same id for the same input a second time", () => {
    expect([importId(REQUEST_17), importId({ ...REQUEST_17 })]).toEqual([
      "4290f81f-c5a2-5f3c-8fba-20164860726d",
      "4290f81f-c5a2-5f3c-8fba-20164860726d",
    ]);
  });

  it.each([
    [
      "another organization",
      { organizationId: ORG_B },
      "d0d3b1f3-2ab1-5156-8da0-7517412aa927",
    ],
    [
      "another type",
      { type: "invoice" },
      "893c5556-65f9-5b60-a148-8df0eb65a7ed",
    ],
    [
      "another source",
      { source: "other" },
      "37e1b9d0-9bdb-5c09-a137-dfa66c10d653",
    ],
    ["another source id", { id: "18" }, "4ef36226-4849-5be2-9955-ac9f9830a277"],
    [
      "letters outside ASCII",
      { type: "zamówienie", id: "ż/17 €" },
      "30062194-00a0-545c-8c99-8670f5805ca5",
    ],
  ])("gives another id for %s", (_name, change, expected) => {
    expect(importId({ ...REQUEST_17, ...change })).toBe(expected);
  });

  it("gives a person one id in every organization, because the organization is left out", () => {
    expect(importId({ source: "old-app", type: "user", id: "17" })).toBe(
      "958d883a-554d-531e-b6ec-d4f15fbbf01c",
    );
  });

  it("keeps the type apart from the id", () => {
    expect([
      importId({ ...REQUEST_17, type: "ab", id: "c" }),
      importId({ ...REQUEST_17, type: "a", id: "bc" }),
    ]).toEqual([
      "27a2f59c-5a17-5fcb-833b-7ceff934d0bc",
      "20b639bc-0b16-50ee-af1d-c5297548014b",
    ]);
  });

  test.prop([text, text, text, text])(
    "is a UUID of version 5 for any text",
    (source, organizationId, type, id) => {
      expect(importId({ source, organizationId, type, id })).toMatch(
        VERSION_5_UUID,
      );
    },
  );

  test.prop([parts, parts])(
    "is equal only for equal parts, also when they contain separators",
    (left, right) => {
      expect(idOf(left) === idOf(right)).toBe(
        left.every((part, index) => part === right[index]),
      );
    },
  );

  test.prop([textWithSeparators, textWithSeparators, textWithSeparators])(
    "does not change its meaning when text moves from one part to the next",
    (start, moved, end) => {
      const ids = [
        [`${start}${moved}`, end, "type", "id"],
        [start, `${moved}${end}`, "type", "id"],
        ["source", `${start}${moved}`, end, "id"],
        ["source", start, `${moved}${end}`, "id"],
        ["source", "organization", `${start}${moved}`, end],
        ["source", "organization", start, `${moved}${end}`],
      ].map(idOf);

      expect(new Set(ids).size).toBe(6);
    },
  );
});
