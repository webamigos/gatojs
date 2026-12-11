import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { devtoolsEntryStore } from "../entry-store-instance";
import { useNarrowPupil } from "../use-pupil";

const entry = (seq: number): DevtoolsEntry => ({
  seq,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
});

const append = (seq: number) =>
  act(() => devtoolsEntryStore.append([entry(seq)]));
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  devtoolsEntryStore.reset("t1");
  devtoolsEntryStore.clear();
  vi.useFakeTimers();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: false, media: query }),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useNarrowPupil", () => {
  it("is false until an entry arrives", () => {
    const { result } = renderHook(() => useNarrowPupil());

    expect(result.current).toBe(false);
  });

  it("restarts the 300 ms timer on rapid appends", () => {
    const { result } = renderHook(() => useNarrowPupil());

    append(1);
    advance(200);
    append(2);
    advance(200);
    expect(result.current).toBe(true);

    advance(99);
    expect(result.current).toBe(true);

    advance(1);
    expect(result.current).toBe(false);
  });

  it("clears the timer on unmount", () => {
    const { unmount } = renderHook(() => useNarrowPupil());
    append(1);
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops listening to the store on unmount", () => {
    const { unmount } = renderHook(() => useNarrowPupil());
    unmount();

    append(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("schedules no timer when idle and unmounted", () => {
    const { unmount } = renderHook(() => useNarrowPupil());

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not narrow when reduced motion is preferred", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({ matches: true, media: query }),
    });
    const { result } = renderHook(() => useNarrowPupil());

    append(1);

    expect(result.current).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
