import { beforeEach, describe, expect, it } from "vitest";
import { setNewestEntry } from "../newest-entries";

let entries: Map<string, number>;

beforeEach(() => {
  entries = new Map();
  for (let index = 0; index < 10_000; index += 1) {
    setNewestEntry(entries, `key-${index}`, index);
  }
});

describe("setNewestEntry", () => {
  it("keeps 10,000 entries", () => {
    expect(entries.size).toBe(10_000);
    expect(entries.get("key-0")).toBe(0);
    expect(entries.get("key-9999")).toBe(9999);
  });

  it("drops only the oldest entry for the 10,001st", () => {
    setNewestEntry(entries, "key-10000", 10_000);

    expect(entries.size).toBe(10_000);
    expect(entries.has("key-0")).toBe(false);
    expect(entries.has("key-1")).toBe(true);
    expect(entries.get("key-10000")).toBe(10_000);
  });

  it("drops nothing when a known key is set again in a full map", () => {
    setNewestEntry(entries, "key-0", 7);

    expect(entries.size).toBe(10_000);
    expect(entries.get("key-0")).toBe(7);
    expect(entries.has("key-1")).toBe(true);
  });

  it("makes a key that is set again the newest, so the next one is dropped", () => {
    setNewestEntry(entries, "key-0", 7);
    setNewestEntry(entries, "key-10000", 10_000);

    expect(entries.get("key-0")).toBe(7);
    expect(entries.has("key-1")).toBe(false);
    expect(entries.has("key-2")).toBe(true);
  });
});
