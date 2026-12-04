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

import {
  OVERVIEW_POLL_HIDDEN_MS,
  OVERVIEW_POLL_VISIBLE_MS,
  useOverviewPolling,
} from "../use-overview-polling";

function setVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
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
});

describe("useOverviewPolling", () => {
  it("polls every 5 000 ms while the tab is visible", () => {
    expect(OVERVIEW_POLL_VISIBLE_MS).toBe(5000);
  });

  it("polls every 30 000 ms while the tab is hidden", () => {
    expect(OVERVIEW_POLL_HIDDEN_MS).toBe(30000);
  });

  it("does not refresh before the visible interval elapses", () => {
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(4999);
    });

    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("refreshes once after 5 000 ms on a visible tab", () => {
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes twice after 10 000 ms on a visible tab", () => {
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  it("does not refresh at 29 999 ms on a hidden tab", () => {
    setVisibility("hidden");
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(29_999);
    });

    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("refreshes once at 30 000 ms on a hidden tab", () => {
    setVisibility("hidden");
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes only once in 60 000 ms minus one tick on a hidden tab", () => {
    setVisibility("hidden");
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(59_999);
    });

    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("stops refreshing after unmount", () => {
    const { unmount } = renderHook(() => useOverviewPolling());

    unmount();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("leaves no pending timers after unmount", () => {
    const { unmount } = renderHook(() => useOverviewPolling());

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("re-reads the visibility when it schedules the next tick", () => {
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(7000);
    });
    setVisibility("hidden");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);

    act(() => {
      vi.advanceTimersByTime(29_999);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(3);
  });

  it("returns to the visible interval once the tab is visible again at the next tick", () => {
    setVisibility("hidden");
    renderHook(() => useOverviewPolling());

    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    setVisibility("visible");
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  it("restarts with a single timer when the router instance changes", () => {
    const oldRefresh = vi.fn();
    routerState.current = { refresh: oldRefresh };
    const { rerender } = renderHook(() => useOverviewPolling());
    const newRefresh = vi.fn();
    routerState.current = { refresh: newRefresh };

    rerender();

    expect(vi.getTimerCount()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(oldRefresh).not.toHaveBeenCalled();
    expect(newRefresh).toHaveBeenCalledTimes(1);
  });

  it("keeps the same timer across rerenders with the same router", () => {
    renderHook(() => useOverviewPolling()).rerender();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(vi.getTimerCount()).toBe(1);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
