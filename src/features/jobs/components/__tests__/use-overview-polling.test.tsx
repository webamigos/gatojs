import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRefresh, routerState } = vi.hoisted(() => {
  const refresh = vi.fn();
  return {
    mockRefresh: refresh,
    routerState: { current: { refresh } as { refresh: () => void } },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => routerState.current,
}));

import { useOverviewPolling } from "../use-overview-polling";

function setVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => state === "hidden",
  });
}

async function changeTab(state: "visible" | "hidden"): Promise<void> {
  await act(async () => {
    setVisibility(state);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  mockRefresh.mockReset();
  routerState.current = { refresh: mockRefresh };
  setVisibility("visible");
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
  Reflect.deleteProperty(document, "hidden");
});

describe("useOverviewPolling", () => {
  it("does not refresh before 5 000 ms on a visible tab", async () => {
    renderHook(() => useOverviewPolling());

    await advance(4999);

    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("refreshes once after 5 000 ms on a visible tab", async () => {
    renderHook(() => useOverviewPolling());

    await advance(5000);

    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("keeps refreshing every 5 000 ms on a visible tab", async () => {
    renderHook(() => useOverviewPolling());

    await advance(10_000);
    expect(mockRefresh).toHaveBeenCalledTimes(2);

    await advance(50_000);
    expect(mockRefresh).toHaveBeenCalledTimes(12);
  });

  it("does not refresh in a tab that is hidden from the start", async () => {
    setVisibility("hidden");
    renderHook(() => useOverviewPolling());

    await advance(600_000);

    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("stops when the tab is hidden and refreshes once at once when it is visible again", async () => {
    renderHook(() => useOverviewPolling());
    await advance(7000);
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await changeTab("hidden");
    await advance(600_000);
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await changeTab("visible");
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  it("returns to the 5 000 ms cadence after the refresh made on return", async () => {
    setVisibility("hidden");
    renderHook(() => useOverviewPolling());
    await advance(20_000);

    await changeTab("visible");
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await advance(4999);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  it("stops refreshing after unmount", async () => {
    const { unmount } = renderHook(() => useOverviewPolling());

    unmount();
    await advance(60_000);
    await changeTab("hidden");
    await changeTab("visible");

    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("leaves no pending timers after unmount", () => {
    const { unmount } = renderHook(() => useOverviewPolling());

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("refreshes only the newest router when the router instance changes", async () => {
    const oldRefresh = vi.fn();
    routerState.current = { refresh: oldRefresh };
    const { rerender } = renderHook(() => useOverviewPolling());
    const newRefresh = vi.fn();
    routerState.current = { refresh: newRefresh };

    rerender();

    expect(vi.getTimerCount()).toBe(1);
    await advance(5000);
    expect(oldRefresh).not.toHaveBeenCalled();
    expect(newRefresh).toHaveBeenCalledTimes(1);
  });

  it("does not restart the 5 000 ms wait when the page renders again", async () => {
    const { rerender } = renderHook(() => useOverviewPolling());

    await advance(4000);
    rerender();
    await advance(1000);

    expect(vi.getTimerCount()).toBe(1);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
