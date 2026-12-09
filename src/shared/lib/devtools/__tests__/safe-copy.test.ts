import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { snapshot, summarizeThrown } from "../safe-copy";

describe("summarizeThrown", () => {
  it("summarizes an Error with its name and message", () => {
    expect(summarizeThrown(new Error("boom"))).toEqual({
      name: "Error",
      message: "boom",
    });
  });

  it("keeps the name of an Error subclass", () => {
    expect(summarizeThrown(new TypeError("bad type"))).toEqual({
      name: "TypeError",
      message: "bad type",
    });
  });

  it("summarizes a thrown string as an Error with that message", () => {
    expect(summarizeThrown("boom")).toEqual({ name: "Error", message: "boom" });
  });

  it("summarizes thrown primitives through their string form", () => {
    expect(summarizeThrown(42)).toEqual({ name: "Error", message: "42" });
    expect(summarizeThrown(null)).toEqual({ name: "Error", message: "null" });
    expect(summarizeThrown(undefined)).toEqual({
      name: "Error",
      message: "undefined",
    });
  });

  it("summarizes a thrown plain object through its string form", () => {
    expect(summarizeThrown({})).toEqual({
      name: "Error",
      message: "[object Object]",
    });
  });

  it("returns the unreadable fallback for an object without a prototype", () => {
    expect(summarizeThrown(Object.create(null))).toEqual({
      name: "Error",
      message: "[unreadable thrown value]",
    });
  });

  it("returns the unreadable fallback when toString throws", () => {
    const hostile = {
      toString() {
        throw new Error("no string");
      },
    };

    expect(summarizeThrown(hostile)).toEqual({
      name: "Error",
      message: "[unreadable thrown value]",
    });
  });

  it("returns the unreadable fallback for an Error whose message getter throws", () => {
    const error = new Error("x");
    Object.defineProperty(error, "message", {
      get() {
        throw new Error("no message");
      },
    });

    expect(summarizeThrown(error)).toEqual({
      name: "Error",
      message: "[unreadable thrown value]",
    });
  });

  it("returns the unreadable fallback for an Error whose name getter throws", () => {
    const error = new Error("x");
    Object.defineProperty(error, "name", {
      get() {
        throw new Error("no name");
      },
    });

    expect(summarizeThrown(error)).toEqual({
      name: "Error",
      message: "[unreadable thrown value]",
    });
  });
});

describe("snapshot", () => {
  it("returns a deep copy that later mutation of the original does not change", () => {
    const original = { id: "1", nested: { label: "a" }, list: [1, 2] };

    const copy = snapshot(original);
    original.nested.label = "changed";
    original.list.push(3);

    expect(copy).toEqual({ id: "1", nested: { label: "a" }, list: [1, 2] });
  });

  it("returns a new object, not the original reference", () => {
    const original = { id: "1" };

    expect(snapshot(original)).not.toBe(original);
  });

  it("returns primitives unchanged", () => {
    expect(snapshot("x")).toBe("x");
    expect(snapshot(7)).toBe(7);
    expect(snapshot(null)).toBeNull();
    expect(snapshot(undefined)).toBeUndefined();
  });

  it("keeps dates and circular references", () => {
    const circular: { self?: unknown; at: Date } = {
      at: new Date("2026-12-08T10:00:00.000Z"),
    };
    circular.self = circular;

    const copy = snapshot(circular) as typeof circular;

    expect(copy.at.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(copy.self).toBe(copy);
    expect(copy).not.toBe(circular);
  });

  it("returns the uncopyable marker for a function", () => {
    expect(snapshot(() => undefined)).toBe("[uncopyable]");
  });

  it("returns the uncopyable marker for an object holding a function", () => {
    expect(snapshot({ id: "1", callback: () => undefined })).toBe(
      "[uncopyable]",
    );
  });

  it("returns the uncopyable marker for a nested symbol", () => {
    expect(snapshot({ nested: { key: Symbol("x") } })).toBe("[uncopyable]");
  });

  test.prop([fc.jsonValue()])(
    "a JSON value is copied equal to the original",
    (value) => {
      expect(snapshot(value)).toEqual(value);
    },
  );
});
