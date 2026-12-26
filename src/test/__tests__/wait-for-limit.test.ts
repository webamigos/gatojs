import { describe, expect, it, vi } from "vitest";

const never = () => {
  throw new Error("not yet");
};

async function millisecondsUntilRefusal(
  wait: Promise<unknown>,
): Promise<number> {
  const start = performance.now();
  await expect(wait).rejects.toThrow("not yet");
  return performance.now() - start;
}

describe("vi.waitFor in the tests of the repository", () => {
  it("still waits after 1.2 seconds when it has no limit of its own", async () => {
    const start = performance.now();
    const isReady = () => {
      if (performance.now() - start < 1_200) {
        throw new Error("not yet");
      }
      return "ready";
    };

    expect(await vi.waitFor(isReady, { interval: 10 })).toBe("ready");
  });

  it("returns at once when the condition is already true", async () => {
    expect(await vi.waitFor(() => 7)).toBe(7);
  });

  it.each([
    ["a number", 30],
    ["an option", { timeout: 30, interval: 5 }],
  ])("keeps a shorter limit given as %s", async (_label, options) => {
    expect(
      await millisecondsUntilRefusal(vi.waitFor(never, options)),
    ).toBeLessThan(5_000);
  });
});
