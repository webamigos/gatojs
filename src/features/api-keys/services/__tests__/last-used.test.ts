import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimLastUsedUpdate } from "../last-used";
import { clearSharedState } from "./process-copy-fixture";

function claimMany(count: number): void {
  for (let index = 0; index < count; index += 1) {
    claimLastUsedUpdate(`key-${index}`);
  }
}

beforeEach(() => {
  clearSharedState();
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
});

afterEach(() => {
  vi.useRealTimers();
  clearSharedState();
});

describe("claimLastUsedUpdate", () => {
  it("remembers at most 10,000 keys and forgets the oldest", () => {
    claimMany(10_001);

    expect(claimLastUsedUpdate("key-10000")).toBe(false);
    expect(claimLastUsedUpdate("key-1")).toBe(false);
    expect(claimLastUsedUpdate("key-0")).toBe(true);
  });

  it("counts a key used again after its minute as new, so the next key does not push it out", () => {
    claimMany(10_000);
    vi.advanceTimersByTime(60_000);
    expect(claimLastUsedUpdate("key-0")).toBe(true);
    expect(claimLastUsedUpdate("key-10000")).toBe(true);

    expect(claimLastUsedUpdate("key-0")).toBe(false);
  });
});
