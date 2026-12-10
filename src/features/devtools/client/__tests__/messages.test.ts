import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

const leafKeys = (value: unknown, prefix = ""): string[] => {
  if (typeof value !== "object" || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    leafKeys(child, prefix === "" ? key : `${prefix}.${key}`),
  );
};

describe("dev console messages", () => {
  it("has the same keys in pl and en", () => {
    expect(leafKeys(pl).sort()).toEqual(leafKeys(en).sort());
  });

  it("is not empty", () => {
    expect(leafKeys(en).length).toBeGreaterThan(0);
  });

  it("has no empty strings", () => {
    const emptyKeys = (value: unknown, prefix = ""): string[] => {
      if (typeof value === "string") {
        return value === "" ? [prefix] : [];
      }
      if (typeof value !== "object" || value === null) {
        return [];
      }
      return Object.entries(value).flatMap(([key, child]) =>
        emptyKeys(child, prefix === "" ? key : `${prefix}.${key}`),
      );
    };
    expect(emptyKeys(pl)).toEqual([]);
    expect(emptyKeys(en)).toEqual([]);
  });
});
