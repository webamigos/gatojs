import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { test } from "@fast-check/vitest";
import { DEFAULT_NEXT_PATH, safeNextPath } from "../safe-next-path";

describe("safeNextPath", () => {
  it("exposes /dashboard as the default path", () => {
    expect(DEFAULT_NEXT_PATH).toBe("/dashboard");
  });

  it.each([
    "/accept-invitation/abc",
    "/dashboard?tab=1",
    "/a/b#c",
    "/%2F%2Fevil",
    "/a b",
    "/café",
    "/\u0080",
    "/",
  ])("accepts the local path %j unchanged", (value) => {
    expect(safeNextPath(value)).toBe(value);
  });

  it.each([
    ["protocol-relative host", "//evil.example"],
    ["slash followed by backslash", "/\\evil.example"],
    ["double backslash", "\\\\evil.example"],
    ["backslash inside a path", "/ok\\path"],
    ["https url", "https://evil.example/x"],
    ["javascript scheme", "javascript:alert(1)"],
    ["data scheme", "data:text/html,x"],
    ["empty string", ""],
    ["relative path without a leading slash", "dashboard"],
    ["leading space", " /dashboard"],
    ["newline inside", "/ok\nx"],
    ["carriage return inside", "/ok\rx"],
    ["tab inside", "/ok\tx"],
    ["null character at the end", "/ok\u0000"],
    ["unit separator 0x1f", "/ok\u001fx"],
    ["delete character 0x7f", "/ok\u007fx"],
    ["slash tab slash", "/\t/evil.example"],
  ])("rejects %s and returns /dashboard", (_label, value) => {
    expect(safeNextPath(value)).toBe("/dashboard");
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a number", 42],
    ["an array of paths", ["/a"]],
    ["an object", { toString: () => "/a" }],
    ["a boolean", true],
  ])(
    "rejects a non-string value (%s) and returns /dashboard",
    (_label, value) => {
      expect(safeNextPath(value)).toBe("/dashboard");
    },
  );

  it("accepts a path of exactly 512 characters", () => {
    const value = "/" + "a".repeat(511);

    expect(value).toHaveLength(512);
    expect(safeNextPath(value)).toBe(value);
  });

  it("rejects a path of 513 characters", () => {
    const value = "/" + "a".repeat(512);

    expect(value).toHaveLength(513);
    expect(safeNextPath(value)).toBe("/dashboard");
  });

  it("returns the custom fallback for a rejected value", () => {
    expect(safeNextPath("//evil.example", "/home")).toBe("/home");
    expect(safeNextPath(undefined, "/home")).toBe("/home");
    expect(safeNextPath("https://evil.example", "/home")).toBe("/home");
  });

  it("does not return the custom fallback for an accepted value", () => {
    expect(safeNextPath("/accept-invitation/abc", "/home")).toBe(
      "/accept-invitation/abc",
    );
  });

  it("returns the fallback as given, without validating it", () => {
    expect(safeNextPath(null, "/x")).toBe("/x");
  });

  test.prop([fc.string({ unit: "binary" })])(
    "returns the fallback or a single-slash local path without backslashes",
    (value) => {
      const result = safeNextPath(value);

      const isFallback = result === "/dashboard";
      const isLocalPath =
        result.startsWith("/") &&
        !result.startsWith("//") &&
        !result.includes("\\");
      expect(isFallback || isLocalPath).toBe(true);
    },
  );

  test.prop([fc.string({ unit: "binary" }), fc.constantFrom("/home", "/x")])(
    "never returns anything but the given fallback or the input",
    (value, fallback) => {
      const result = safeNextPath(value, fallback);

      expect(result === fallback || result === value).toBe(true);
    },
  );

  test.prop([fc.string({ unit: "binary" })])("is idempotent", (value) => {
    const once = safeNextPath(value);

    expect(safeNextPath(once)).toBe(once);
  });

  test.prop([fc.string({ unit: "binary" }).filter((s) => !s.startsWith("/"))])(
    "returns the fallback for any string not starting with a slash",
    (value) => {
      expect(safeNextPath(value)).toBe("/dashboard");
    },
  );

  test.prop([
    fc.string({ unit: "grapheme-ascii" }),
    fc.string({ unit: "grapheme-ascii" }),
  ])(
    "returns the fallback for any path containing a backslash",
    (before, after) => {
      expect(safeNextPath("/" + before + "\\" + after)).toBe("/dashboard");
    },
  );

  test.prop([
    fc.string({ unit: "grapheme-ascii" }),
    fc.integer({ min: 0, max: 31 }),
    fc.string({ unit: "grapheme-ascii" }),
  ])(
    "returns the fallback for any path containing a control character",
    (before, code, after) => {
      const value = "/" + before + String.fromCharCode(code) + after;

      expect(safeNextPath(value)).toBe("/dashboard");
    },
  );

  test.prop([fc.string({ unit: "binary", minLength: 513 })])(
    "returns the fallback for any string longer than 512 characters",
    (value) => {
      expect(safeNextPath("/" + value)).toBe("/dashboard");
    },
  );

  test.prop([
    fc.stringMatching(/^[a-z0-9\-_/]{0,40}$/).map((tail) => "/x" + tail),
  ])("accepts plain alphanumeric paths unchanged", (value) => {
    expect(safeNextPath(value)).toBe(value);
  });
});
