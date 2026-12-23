import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endsWithin } from "../ends-within";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function workOf(ms: number, end: "resolve" | "reject"): Promise<void> {
  return new Promise((resolve, reject) => {
    setTimeout(
      () => (end === "resolve" ? resolve() : reject(new Error("work failed"))),
      ms,
    );
  });
}

describe("endsWithin", () => {
  it("is true and leaves no timer when the work ends first", async () => {
    const result = endsWithin(workOf(5, "resolve"), 2000);
    await vi.advanceTimersByTimeAsync(5);

    await expect(result).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes on the error and leaves no timer when the work fails first", async () => {
    const result = expect(
      endsWithin(workOf(5, "reject"), 2000),
    ).rejects.toThrow("work failed");
    await vi.advanceTimersByTimeAsync(5);

    await result;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is false when the limit passes first", async () => {
    const result = endsWithin(new Promise(() => undefined), 2000);
    await vi.advanceTimersByTimeAsync(2000);

    await expect(result).resolves.toBe(false);
  });
});
