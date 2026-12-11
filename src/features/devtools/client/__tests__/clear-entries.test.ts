import { afterEach, describe, expect, it, vi } from "vitest";
import { clearServerEntries } from "../clear-entries";

const stubFetch = (implementation: () => Promise<unknown>) => {
  const fetchMock = vi.fn(implementation);
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: fetchMock,
  });
  return fetchMock;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("clearServerEntries", () => {
  it("sends DELETE to the entries route and returns true for a 204", async () => {
    const fetchMock = stubFetch(
      async () => new Response(null, { status: 204 }),
    );

    await expect(clearServerEntries()).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledWith("/api/gato/devtools/entries", {
      method: "DELETE",
    });
  });

  it("returns false for a non-ok answer", async () => {
    stubFetch(async () => new Response(null, { status: 401 }));

    await expect(clearServerEntries()).resolves.toBe(false);
  });

  it("returns false when the request throws", async () => {
    stubFetch(async () => {
      throw new TypeError("network down");
    });

    await expect(clearServerEntries()).resolves.toBe(false);
  });
});
