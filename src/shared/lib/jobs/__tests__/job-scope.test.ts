// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isInJobScope, runInJobScope } from "../job-scope";

describe("job scope", () => {
  it("is not active outside a job", () => {
    expect(isInJobScope()).toBe(false);
  });

  it("is active inside the callback", () => {
    expect(runInJobScope(() => isInJobScope())).toBe(true);
  });

  it("returns the callback result", () => {
    expect(runInJobScope(() => 42)).toBe(42);
  });

  it("stays active across awaits and timers", async () => {
    const seen = await runInJobScope(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 5));
      return isInJobScope();
    });

    expect(seen).toBe(true);
  });

  it("is not active again after the callback finished", async () => {
    await runInJobScope(async () => undefined);

    expect(isInJobScope()).toBe(false);
  });

  it("is not active after the callback threw", () => {
    expect(() =>
      runInJobScope(() => {
        throw new Error("boom");
      }),
    ).toThrow("boom");

    expect(isInJobScope()).toBe(false);
  });

  it("does not leak into a concurrent task started outside the scope", async () => {
    const outside = new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(isInJobScope()), 5);
    });

    await runInJobScope(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await expect(outside).resolves.toBe(false);
  });
});
