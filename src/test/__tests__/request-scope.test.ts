// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  currentRequestHeaders,
  isInsideRequest,
  reactWithRequestScope,
  requestScopedCache,
  withRequest,
} from "../request-scope";

describe("requestScopedCache", () => {
  it("calls through on every call outside a request", () => {
    const compute = vi.fn((value: number) => ({ value }));
    const cached = requestScopedCache(compute);

    cached(1);
    cached(1);

    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("memoizes per argument list inside one request", async () => {
    const compute = vi.fn((value: number) => ({ value }));
    const cached = requestScopedCache(compute);

    const [first, second, other] = await withRequest(() => [
      cached(1),
      cached(1),
      cached(2),
    ]);

    expect(first).toBe(second);
    expect(other).toEqual({ value: 2 });
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("does not share values between two requests", async () => {
    const compute = vi.fn(() => ({}));
    const cached = requestScopedCache(compute);

    const first = await withRequest(() => cached());
    const second = await withRequest(() => cached());

    expect(first).not.toBe(second);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("keeps two wrappers of the same function apart", async () => {
    const compute = vi.fn(() => ({}));
    const one = requestScopedCache(compute);
    const two = requestScopedCache(compute);

    await withRequest(() => {
      one();
      two();
    });

    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("replays a thrown error inside one request without calling again", async () => {
    const compute = vi.fn(() => {
      throw new Error("boom");
    });
    const cached = requestScopedCache(compute);

    await withRequest(() => {
      expect(() => cached()).toThrow("boom");
      expect(() => cached()).toThrow("boom");
    });

    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("memoizes one promise for an async function inside one request", async () => {
    const compute = vi.fn(async () => "value");
    const cached = requestScopedCache(compute);

    await withRequest(async () => {
      expect(cached()).toBe(cached());
      await expect(cached()).resolves.toBe("value");
    });

    expect(compute).toHaveBeenCalledTimes(1);
  });
});

describe("withRequest", () => {
  it("exposes the request headers only inside the request", async () => {
    const headers = new Headers({ cookie: "session=request-one" });

    const seen = await withRequest(
      () => currentRequestHeaders()?.get("cookie"),
      headers,
    );

    expect(seen).toBe("session=request-one");
    expect(currentRequestHeaders()).toBeUndefined();
    expect(isInsideRequest()).toBe(false);
  });

  it("keeps parallel requests apart across awaits", async () => {
    const read = async (cookie: string) =>
      withRequest(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return currentRequestHeaders()?.get("cookie");
      }, new Headers({ cookie }));

    await expect(
      Promise.all([read("session=request-a"), read("session=request-b")]),
    ).resolves.toEqual(["session=request-a", "session=request-b"]);
  });
});

describe("reactWithRequestScope", () => {
  it("replaces cache and keeps every other export", () => {
    const createElement = () => null;
    const replaced = reactWithRequestScope({
      createElement,
      cache: () => undefined,
      default: { createElement },
    });

    expect(replaced.createElement).toBe(createElement);
    expect(replaced.cache).toBe(requestScopedCache);
    expect(replaced.default).toEqual({
      createElement,
      cache: requestScopedCache,
    });
  });
});
