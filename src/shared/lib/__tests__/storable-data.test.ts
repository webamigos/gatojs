import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

import { storableData } from "../storable-data";

const halfOrNull = fc.constantFrom("\ud83d", "\ude00", "\u0000");

const cleanUnit = fc
  .string({ unit: "binary", minLength: 1, maxLength: 1 })
  .filter((unit) => unit !== "\u0000" && unit !== "\\");

function jsonValue(unit: fc.Arbitrary<string>) {
  const texts = fc.string({ unit, maxLength: 6 });
  return fc.anything({
    key: texts,
    values: [texts, fc.integer(), fc.boolean(), fc.constant(null)],
    maxDepth: 3,
  });
}

describe("storable data", () => {
  describe("of a value with its own JSON form", () => {
    it.each([
      ["text", "x\ud800", "x\ufffd"],
      ["an object", { "k\u0000": "v\udc00" }, { "k\ufffd": "v\ufffd" }],
      ["a list", ["a", "b\u0000"], ["a", "b\ufffd"]],
    ])("replaces characters in %s", (_what, json, stored) => {
      expect(storableData({ toJSON: () => json })).toStrictEqual(stored);
    });

    it("asks for that form once, with the key of the property", () => {
      const inObject = vi.fn((_key: string) => "a\u0000");
      const inList = vi.fn((_key: string) => "b\u0000");
      const alone = vi.fn((_key: string) => "c\u0000");

      expect(
        storableData({
          "price\u0000": { toJSON: inObject },
          list: ["first", { toJSON: inList }],
        }),
      ).toStrictEqual({ "price\ufffd": "a\ufffd", list: ["first", "b\ufffd"] });
      expect(storableData({ toJSON: alone })).toBe("c\ufffd");

      expect(inObject.mock.calls).toEqual([["price\u0000"]]);
      expect(inList.mock.calls).toEqual([["1"]]);
      expect(alone.mock.calls).toEqual([[""]]);
    });

    it("reads the form as it is, even when the form has one too", () => {
      const again = vi.fn(() => "again");

      expect(
        storableData({ toJSON: () => ({ text: "x\u0000", toJSON: again }) }),
      ).toStrictEqual({ text: "x\ufffd" });
      expect(again).not.toHaveBeenCalled();
    });

    it("asks a value inside the form for its own form", () => {
      const inner = vi.fn((_key: string) => "x\u0000");

      expect(
        storableData({ toJSON: () => ({ inner: { toJSON: inner } }) }),
      ).toStrictEqual({ inner: "x\ufffd" });
      expect(inner.mock.calls).toEqual([["inner"]]);
    });

    it.each([
      ["text", "clean"],
      ["an object", { text: "clean" }],
      ["not a number", Number.NaN],
      ["null", null],
      ["undefined", undefined],
    ])("is the same object when its form is %s to keep", (_what, json) => {
      const value = { toJSON: () => json };

      expect(storableData(value)).toBe(value);
    });

    it("treats a toJSON that is not a function as data", () => {
      expect(storableData({ toJSON: "x\u0000" })).toStrictEqual({
        toJSON: "x\ufffd",
      });
    });
  });

  it("keeps the last value of keys that become equal", () => {
    expect(
      storableData({ "k\u0000": "first", "k\ud800": "second" }),
    ).toStrictEqual({ "k\ufffd": "second" });
    expect(
      storableData({ "k\ufffd": "first", "k\u0000": "second" }),
    ).toStrictEqual({ "k\ufffd": "second" });
  });

  it("keeps a key named __proto__ as data", () => {
    expect(
      JSON.stringify(
        storableData(JSON.parse('{"__proto__":{"a":"x\\u0000"}}')),
      ),
    ).toBe('{"__proto__":{"a":"x\ufffd"}}');
  });

  it("leaves functions out only when something is replaced", () => {
    const format = () => "text";
    const clean = { text: "x", format };

    expect(storableData(clean)).toBe(clean);
    expect(clean).toStrictEqual({ text: "x", format });
    expect(storableData({ format, text: "x\u0000" })).toStrictEqual({
      text: "x\ufffd",
    });
  });

  it.each([
    ["an object", { a: "x", b: { c: ["y"] } }],
    ["a list", ["x", ["y"], { a: "z" }]],
    ["an empty object", {}],
    ["an empty list", []],
    ["not a number in an object", { a: Number.NaN }],
    ["not a number in a list", [Number.NaN]],
    ["a date", new Date("2027-01-05T10:00:00.000Z")],
    ["null", null],
    ["undefined", undefined],
    ["a number", 7],
    ["negative zero", -0],
    ["a boolean", false],
  ])("is the same value for %s with nothing to replace", (_what, value) => {
    expect(storableData(value)).toBe(value);
  });

  it("copies only the branch with a replaced text", () => {
    const kept = { text: "clean" };
    const at = new Date("2027-01-05T10:00:00.000Z");

    const inObject = storableData({ kept, at, text: "x\u0000" });
    const inList = storableData([kept, at, null, 7, "x\u0000"]);

    expect(inObject).toStrictEqual({ kept, at, text: "x\ufffd" });
    expect((inObject as { kept: unknown }).kept).toBe(kept);
    expect((inObject as { at: unknown }).at).toBe(at);
    expect(inList).toStrictEqual([kept, at, null, 7, "x\ufffd"]);
    expect((inList as unknown[])[0]).toBe(kept);
    expect((inList as unknown[])[1]).toBe(at);
  });

  it.each([
    ["a key", { "k\u0000": 1, same: 2 }, { "k\ufffd": 1, same: 2 }],
    ["a value", { same: 2, k: "\ud800" }, { same: 2, k: "\ufffd" }],
  ])("replaces %s next to an entry to keep", (_what, value, stored) => {
    expect(storableData(value)).toStrictEqual(stored);
  });

  test.prop([jsonValue(fc.oneof(cleanUnit, halfOrNull))])(
    "never holds half of a character or a null character",
    (value) => {
      expect(JSON.stringify(storableData(value))).not.toMatch(
        /\\u(?:0000|d[89a-f])/,
      );
    },
  );

  test.prop([jsonValue(cleanUnit)])(
    "is the given value when all of it can be stored",
    (value) => {
      expect(storableData(value)).toBe(value);
    },
  );
});
