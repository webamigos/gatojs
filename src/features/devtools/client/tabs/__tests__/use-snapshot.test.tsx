import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSnapshot } from "../context/use-snapshot";

const SNAPSHOT = { schemaVersion: 2, modules: [] };

const installFetch = (impl: (url: string, init: RequestInit) => unknown) => {
  const fetchMock = vi.fn(impl);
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

describe("useSnapshot", () => {
  it("is null before the response and the parsed snapshot after", async () => {
    installFetch(async () => ({ ok: true, json: async () => SNAPSHOT }));

    const { result } = renderHook(() => useSnapshot());

    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual(SNAPSHOT));
  });

  it("requests the snapshot endpoint with an abort signal", async () => {
    const fetchMock = installFetch(async () => ({
      ok: true,
      json: async () => SNAPSHOT,
    }));

    const { result } = renderHook(() => useSnapshot());
    await waitFor(() => expect(result.current).not.toBeNull());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/gato/devtools/snapshot");
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it("stays null when the response is not ok", async () => {
    const json = vi.fn(async () => SNAPSHOT);
    const fetchMock = installFetch(async () => ({ ok: false, json }));

    const { result } = renderHook(() => useSnapshot());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(result.current).toBeNull();
    expect(json).not.toHaveBeenCalled();
  });

  it("stays null when the request fails", async () => {
    const fetchMock = installFetch(async () => {
      throw new Error("network down");
    });

    const { result } = renderHook(() => useSnapshot());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(result.current).toBeNull();
  });

  it("aborts the request when unmounted", async () => {
    const fetchMock = installFetch(() => new Promise(() => undefined));

    const { unmount } = renderHook(() => useSnapshot());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);

    unmount();

    expect(signal.aborted).toBe(true);
  });

  it("ignores the answer of an aborted request that settles last", async () => {
    const stale = { schemaVersion: 2, modules: [{ key: "stale" }] };
    const fresh = { schemaVersion: 2, modules: [{ key: "fresh" }] };
    const releases: (() => void)[] = [];
    let call = 0;
    installFetch(() => {
      call += 1;
      const answer = call === 1 ? stale : fresh;
      return new Promise((resolve) => {
        releases.push(() => resolve({ ok: true, json: async () => answer }));
      });
    });

    const { result } = renderHook(() => useSnapshot(), {
      reactStrictMode: true,
    });
    await waitFor(() => expect(releases).toHaveLength(2));
    releases[1]();
    await waitFor(() => expect(result.current).toEqual(fresh));
    releases[0]();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(result.current).toEqual(fresh);
  });
});
