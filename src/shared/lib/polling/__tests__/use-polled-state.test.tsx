import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePolledState } from "../use-polled-state";

interface Work {
  status: "running" | "done";
  progress: number;
}

type Load = () => Promise<Work>;

const QUEUED: Work = { status: "running", progress: 0 };
const HALF: Work = { status: "running", progress: 50 };
const ALMOST: Work = { status: "running", progress: 90 };
const DONE: Work = { status: "done", progress: 100 };

const isDone = (work: Work): boolean => work.status === "done";

function deferred() {
  let resolve!: (work: Work) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Work>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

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

async function settle(change: () => void): Promise<void> {
  await act(async () => {
    change();
    await vi.advanceTimersByTimeAsync(0);
  });
}

function renderPolledState(load: Load, initial: Work = QUEUED) {
  return renderHook(() =>
    usePolledState({ initial, load, isDone, intervalMs: 2000 }),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  setVisibility("visible");
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
  Reflect.deleteProperty(document, "hidden");
});

describe("usePolledState cadence", () => {
  it("starts with the initial state and no failure", () => {
    const { result } = renderPolledState(vi.fn<Load>());

    expect(result.current.state).toEqual({ status: "running", progress: 0 });
    expect(result.current.failed).toBe(false);
  });

  it("never loads when the initial state is done", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result } = renderPolledState(load, DONE);

    await advance(60_000);
    await changeTab("hidden");
    await changeTab("visible");
    await advance(60_000);

    expect(load).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({ status: "done", progress: 100 });
  });

  it("makes the first call one interval after the mount", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result } = renderPolledState(load);

    await advance(1999);
    expect(load).toHaveBeenCalledTimes(0);

    await advance(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("makes three calls and then none when the third answer is done", async () => {
    const load = vi
      .fn<Load>()
      .mockResolvedValueOnce(HALF)
      .mockResolvedValueOnce(ALMOST)
      .mockResolvedValue(DONE);
    const { result } = renderPolledState(load);

    await advance(4000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 90 });

    await advance(2000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(result.current.state).toEqual({ status: "done", progress: 100 });

    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("does not render or load again once the work is done", async () => {
    const load = vi.fn<Load>().mockResolvedValue(DONE);
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return usePolledState({
        initial: QUEUED,
        load,
        isDone,
        intervalMs: 2000,
      });
    });
    await advance(2000);
    const rendersWhenDone = renders;

    await advance(60_000);
    await changeTab("hidden");
    await changeTab("visible");
    await advance(60_000);

    expect(renders).toBe(rendersWhenDone);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("waits 5 000 ms between calls when no interval is given", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    renderHook(() => usePolledState({ initial: QUEUED, load, isDone }));

    await advance(4999);
    expect(load).toHaveBeenCalledTimes(0);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(4999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("counts the interval from the previous answer, so slow calls never overlap", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(ALMOST);
    renderPolledState(load);

    await advance(12_000);
    expect(load).toHaveBeenCalledTimes(1);

    await settle(() => slow.resolve(HALF));
    await advance(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("takes null as an answer like any other", async () => {
    const load = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
    const { result } = renderHook(() =>
      usePolledState<string | null>({
        initial: "running",
        load,
        isDone: (state) => state === null,
        intervalMs: 2000,
      }),
    );

    await advance(60_000);

    expect(result.current.state).toBeNull();
    expect(result.current.failed).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("usePolledState failures", () => {
  it("keeps the old state after one failure and tries again after 4 seconds", async () => {
    const load = vi
      .fn<Load>()
      .mockResolvedValueOnce(HALF)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(ALMOST);
    const { result } = renderPolledState(load);

    await advance(4000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
    expect(result.current.failed).toBe(false);

    await advance(3999);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(3);
    expect(result.current.state).toEqual({ status: "running", progress: 90 });
  });

  it("waits 4, 8, 16 and 30 seconds after failures one to four and stops after the fifth", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    const { result } = renderPolledState(load);

    await advance(2000);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(3999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(7999);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(3);
    await advance(15_999);
    expect(load).toHaveBeenCalledTimes(3);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(4);
    await advance(29_999);
    expect(load).toHaveBeenCalledTimes(4);
    expect(result.current.failed).toBe(false);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(5);
    expect(result.current.failed).toBe(true);
    expect(result.current.state).toEqual({ status: "running", progress: 0 });

    await advance(600_000);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it("never retries sooner than the interval when the interval is longer than 30 seconds", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    renderHook(() =>
      usePolledState({ initial: QUEUED, load, isDone, intervalMs: 60_000 }),
    );

    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(59_999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("goes back to the interval and to a 4 second retry after a success", async () => {
    const load = vi
      .fn<Load>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(HALF)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(ALMOST);
    renderPolledState(load);

    await advance(14_000);
    expect(load).toHaveBeenCalledTimes(3);
    await advance(1999);
    expect(load).toHaveBeenCalledTimes(3);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(4);
    await advance(3999);
    expect(load).toHaveBeenCalledTimes(4);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it("does not fail after eight failures with a success in the middle", async () => {
    const load = vi
      .fn<Load>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(HALF)
      .mockRejectedValue(new Error("offline"));
    const { result } = renderPolledState(load);

    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(5);
    await advance(30_000);
    expect(load).toHaveBeenCalledTimes(9);
    expect(result.current.failed).toBe(false);

    await advance(30_000);
    expect(load).toHaveBeenCalledTimes(10);
    expect(result.current.failed).toBe(true);
  });

  it("treats a load that throws before it returns a promise as a failure", async () => {
    const load = vi
      .fn<Load>()
      .mockImplementationOnce(() => {
        throw new Error("broken");
      })
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);

    await advance(2000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 0 });
    await advance(3999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("does not call again when the tab comes back after the fifth failure", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    const { result } = renderPolledState(load);
    await advance(60_000);
    expect(result.current.failed).toBe(true);

    await changeTab("hidden");
    await changeTab("visible");
    await advance(600_000);

    expect(load).toHaveBeenCalledTimes(5);
    expect(result.current.failed).toBe(true);
  });
});

describe("usePolledState in a hidden tab", () => {
  it("makes no call while hidden and one call at once when visible again", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result } = renderPolledState(load);

    await advance(1500);
    await changeTab("hidden");
    await advance(600_000);
    expect(load).toHaveBeenCalledTimes(0);

    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("makes no call when it mounts in a hidden tab until the tab is visible", async () => {
    setVisibility("hidden");
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    renderPolledState(load);

    await advance(600_000);
    expect(load).toHaveBeenCalledTimes(0);

    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("drops the old timer and counts the interval from the call made on return", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    renderPolledState(load);

    await advance(1500);
    await changeTab("hidden");
    await advance(100);
    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(1);

    await advance(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("takes the answer that arrives in a hidden tab and waits for the return", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(ALMOST);
    const { result } = renderPolledState(load);
    await advance(2000);

    await changeTab("hidden");
    await settle(() => slow.resolve(HALF));
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
    await advance(600_000);
    expect(load).toHaveBeenCalledTimes(1);

    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 90 });
  });

  it("loads at once on a return before the interval is over, when it mounted in a hidden tab", async () => {
    setVisibility("hidden");
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    renderPolledState(load);

    await advance(500);
    await changeTab("visible");

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("stops for good when the answer that arrives in a hidden tab is done", async () => {
    const slow = deferred();
    const load = vi.fn<Load>().mockReturnValue(slow.promise);
    const { result } = renderPolledState(load);
    await advance(2000);

    await changeTab("hidden");
    await settle(() => slow.resolve(DONE));
    await changeTab("visible");
    await advance(60_000);

    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "done", progress: 100 });
  });

  it("does not start a second call when the tab returns before the answer", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(ALMOST);
    const { result } = renderPolledState(load);
    await advance(2000);

    await changeTab("hidden");
    await changeTab("visible");
    await advance(10_000);
    expect(load).toHaveBeenCalledTimes(1);

    await settle(() => slow.resolve(HALF));
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
    await advance(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("makes one call when the tab becomes visible twice before the answer", async () => {
    const slow = deferred();
    const load = vi.fn<Load>().mockReturnValue(slow.promise);
    renderPolledState(load);

    await changeTab("hidden");
    await changeTab("visible");
    await changeTab("hidden");
    await changeTab("visible");
    await changeTab("visible");

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps counting failures across a hidden tab", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    renderPolledState(load);
    await advance(6000);
    expect(load).toHaveBeenCalledTimes(2);

    await changeTab("hidden");
    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(2);

    await advance(7999);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(3);

    await advance(15_999);
    expect(load).toHaveBeenCalledTimes(3);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(4);
  });
});

describe("usePolledState in a tab hidden after a failure", () => {
  it("keeps the delay across four quick returns", async () => {
    const load = vi
      .fn<Load>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await advance(2000);
    expect(load).toHaveBeenCalledTimes(1);

    await changeTab("hidden");
    await advance(25);
    await changeTab("visible");
    await changeTab("hidden");
    await advance(25);
    await changeTab("visible");
    await changeTab("hidden");
    await advance(25);
    await changeTab("visible");
    await changeTab("hidden");
    await advance(25);
    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.failed).toBe(false);

    await advance(3899);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });

    await advance(1999);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("does not fail for good when the tab keeps coming back", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    const { result } = renderPolledState(load);
    await advance(2000);

    await changeTab("hidden");
    await changeTab("visible");
    await changeTab("hidden");
    await changeTab("visible");
    await changeTab("hidden");
    await changeTab("visible");
    await changeTab("hidden");
    await changeTab("visible");

    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.failed).toBe(false);
  });

  it("calls once and at once on return when the delay is over", async () => {
    const load = vi
      .fn<Load>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(HALF);
    renderPolledState(load);
    await advance(2000);

    await changeTab("hidden");
    await advance(4000);
    expect(load).toHaveBeenCalledTimes(1);
    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(2);

    await advance(1999);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("counts the delay from a failure that arrives in the hidden tab", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(HALF);
    renderPolledState(load);
    await advance(2000);
    await changeTab("hidden");
    await settle(() => slow.reject(new Error("offline")));

    await advance(1000);
    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(1);

    await advance(2999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("calls at once on return again after a success", async () => {
    const load = vi
      .fn<Load>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(HALF);
    renderPolledState(load);
    await advance(6000);
    expect(load).toHaveBeenCalledTimes(2);

    await changeTab("hidden");
    await changeTab("visible");

    expect(load).toHaveBeenCalledTimes(3);
  });

  it("does not hold back a refresh made in the hidden tab", async () => {
    const load = vi
      .fn<Load>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await advance(2000);
    await changeTab("hidden");

    await settle(() => result.current.refresh());
    await changeTab("visible");

    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("usePolledState with a load that does not settle", () => {
  const never = (): Promise<Work> => new Promise(() => {});

  it("gives the call up after 30 seconds and tries again 4 seconds later", async () => {
    const load = vi
      .fn<Load>()
      .mockImplementationOnce(never)
      .mockResolvedValue(DONE);
    const { result } = renderPolledState(load);
    await advance(2000);
    expect(load).toHaveBeenCalledTimes(1);

    await advance(33_999);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.failed).toBe(false);
    await advance(1);

    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "done", progress: 100 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("still takes an answer after 29 999 ms", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(ALMOST);
    const { result } = renderPolledState(load);
    await advance(2000);
    await advance(29_999);

    await settle(() => slow.resolve(HALF));
    expect(result.current.state).toEqual({ status: "running", progress: 50 });

    await advance(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("ignores the late answer", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await advance(33_000);

    await settle(() => slow.resolve(DONE));
    expect(result.current.state).toEqual({ status: "running", progress: 0 });

    await advance(2999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("does not count the late failure of the same call again", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(HALF);
    renderPolledState(load);
    await advance(33_000);

    await settle(() => slow.reject(new Error("too late")));

    await advance(2999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("fails after five such calls", async () => {
    const load = vi.fn<Load>().mockImplementation(never);
    const { result } = renderPolledState(load);

    await advance(209_999);
    expect(load).toHaveBeenCalledTimes(5);
    expect(result.current.failed).toBe(false);
    await advance(1);
    expect(result.current.failed).toBe(true);
    expect(result.current.state).toEqual({ status: "running", progress: 0 });

    await advance(600_000);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it("gives a refresh its own 30 seconds", async () => {
    const load = vi
      .fn<Load>()
      .mockImplementationOnce(never)
      .mockImplementationOnce(never)
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await advance(22_000);

    await settle(() => result.current.refresh());
    expect(load).toHaveBeenCalledTimes(2);

    await advance(33_999);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("gives the call up also in a hidden tab", async () => {
    const load = vi
      .fn<Load>()
      .mockImplementationOnce(never)
      .mockResolvedValue(HALF);
    renderPolledState(load);
    await advance(2000);
    await changeTab("hidden");
    await advance(600_000);
    expect(load).toHaveBeenCalledTimes(1);

    await changeTab("visible");

    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("usePolledState with a wrong interval", () => {
  it.each([999, 1, 0, -1, -5000, Number.NaN])(
    "treats %d as 1 000 ms",
    async (intervalMs) => {
      const load = vi.fn<Load>().mockResolvedValue(HALF);
      renderHook(() =>
        usePolledState({ initial: QUEUED, load, isDone, intervalMs }),
      );

      await advance(999);
      expect(load).toHaveBeenCalledTimes(0);
      await advance(1);
      expect(load).toHaveBeenCalledTimes(1);
      await advance(999);
      expect(load).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(load).toHaveBeenCalledTimes(2);
    },
  );

  it("waits 2 seconds after the first failure", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    renderHook(() =>
      usePolledState({
        initial: QUEUED,
        load,
        isDone,
        intervalMs: Number.NaN,
      }),
    );

    await advance(2999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps 1 001 ms as it is", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    renderHook(() =>
      usePolledState({ initial: QUEUED, load, isDone, intervalMs: 1001 }),
    );

    await advance(1000);
    expect(load).toHaveBeenCalledTimes(0);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("usePolledState refresh", () => {
  it("loads at once and counts the next interval from that answer", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await advance(1000);

    await settle(() => result.current.refresh());
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });

    await advance(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("cancels the waiting timer, so a slow refresh is not doubled", async () => {
    const slow = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(ALMOST);
    const { result } = renderPolledState(load);
    await advance(1000);

    await settle(() => result.current.refresh());
    await advance(10_000);
    expect(load).toHaveBeenCalledTimes(1);

    await settle(() => slow.resolve(HALF));
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("ignores an older answer that arrives after the newer one", async () => {
    const older = deferred();
    const newer = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise)
      .mockResolvedValue(ALMOST);
    const { result } = renderPolledState(load);
    await advance(2000);

    await settle(() => result.current.refresh());
    expect(load).toHaveBeenCalledTimes(2);
    await settle(() => newer.resolve(HALF));
    await settle(() => older.resolve(DONE));
    expect(result.current.state).toEqual({ status: "running", progress: 50 });

    await advance(2000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(result.current.state).toEqual({ status: "running", progress: 90 });
  });

  it("ignores an older answer that arrives before the newer one", async () => {
    const older = deferred();
    const newer = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const { result } = renderPolledState(load);
    await advance(2000);

    await settle(() => result.current.refresh());
    await settle(() => older.resolve(ALMOST));
    expect(result.current.state).toEqual({ status: "running", progress: 0 });
    await advance(10_000);
    expect(load).toHaveBeenCalledTimes(2);

    await settle(() => newer.resolve(HALF));
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("does not count the failure of an older call", async () => {
    const older = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(older.promise)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await advance(2000);

    await settle(() => result.current.refresh());
    await settle(() => older.reject(new Error("too late")));
    await advance(3999);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("takes only the last answer when it is called twice", async () => {
    const first = deferred();
    const second = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockResolvedValue(ALMOST);
    const { result } = renderPolledState(load);

    await settle(() => {
      result.current.refresh();
      result.current.refresh();
    });
    await settle(() => second.resolve(HALF));
    await settle(() => first.resolve(DONE));
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });

    await advance(2000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("starts again after five failures with a clean failure count", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    const { result } = renderPolledState(load);
    await advance(60_000);
    expect(result.current.failed).toBe(true);

    await settle(() => result.current.refresh());
    expect(load).toHaveBeenCalledTimes(6);
    expect(result.current.failed).toBe(false);

    await advance(3999);
    expect(load).toHaveBeenCalledTimes(6);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(7);

    await advance(54_000);
    expect(load).toHaveBeenCalledTimes(10);
    expect(result.current.failed).toBe(true);
  });

  it("clears the failure before the new answer arrives", async () => {
    const pending = deferred();
    const load = vi
      .fn<Load>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(pending.promise);
    const { result } = renderPolledState(load);
    await advance(60_000);
    expect(result.current.failed).toBe(true);

    await settle(() => result.current.refresh());

    expect(result.current.failed).toBe(false);
  });

  it("does not throw to the caller when the load throws", async () => {
    const load = vi
      .fn<Load>()
      .mockImplementationOnce(() => {
        throw new Error("broken");
      })
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);

    await settle(() => {
      expect(() => result.current.refresh()).not.toThrow();
    });
    await advance(4000);

    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("loads once when the work is done and stays stopped if it still is", async () => {
    const load = vi.fn<Load>().mockResolvedValue(DONE);
    const { result } = renderPolledState(load, DONE);

    await settle(() => result.current.refresh());
    await advance(60_000);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("polls again when a refresh of done work finds it running", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result } = renderPolledState(load, DONE);

    await settle(() => result.current.refresh());
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
    await advance(2000);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it("waits for the tab to be visible and then loads once", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await changeTab("hidden");

    await settle(() => result.current.refresh());
    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(0);

    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1999);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("remembers a refresh of done work made in a hidden tab", async () => {
    const load = vi.fn<Load>().mockResolvedValue(DONE);
    const { result } = renderPolledState(load, DONE);
    await changeTab("hidden");

    await settle(() => result.current.refresh());
    expect(load).toHaveBeenCalledTimes(0);
    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(1);

    await changeTab("hidden");
    await changeTab("visible");
    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("remembers a refresh made in a hidden tab after five failures", async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error("offline"));
    const { result } = renderPolledState(load);
    await advance(60_000);
    await changeTab("hidden");

    await settle(() => result.current.refresh());
    expect(load).toHaveBeenCalledTimes(5);

    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(6);
    expect(result.current.failed).toBe(false);
  });

  it("ignores the older answer when the refresh was made in a hidden tab", async () => {
    const older = deferred();
    const load = vi
      .fn<Load>()
      .mockReturnValueOnce(older.promise)
      .mockResolvedValue(HALF);
    const { result } = renderPolledState(load);
    await advance(2000);
    await changeTab("hidden");

    await settle(() => result.current.refresh());
    await settle(() => older.resolve(DONE));
    expect(result.current.state).toEqual({ status: "running", progress: 0 });

    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });
});

describe("usePolledState across renders", () => {
  it("calls the newest load without restarting the timer", async () => {
    const oldLoad = vi.fn<Load>().mockResolvedValue(HALF);
    const newLoad = vi.fn<Load>().mockResolvedValue(ALMOST);
    const { result, rerender } = renderHook(
      ({ load }) =>
        usePolledState({
          initial: { status: "running", progress: 0 },
          load,
          isDone: (work: Work) => work.status === "done",
          intervalMs: 2000,
        }),
      { initialProps: { load: oldLoad } },
    );

    await advance(1500);
    rerender({ load: newLoad });
    await advance(499);
    expect(newLoad).toHaveBeenCalledTimes(0);
    await advance(1);

    expect(oldLoad).toHaveBeenCalledTimes(0);
    expect(newLoad).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 90 });
  });

  it("calls the newest load on refresh", async () => {
    const oldLoad = vi.fn<Load>().mockResolvedValue(HALF);
    const newLoad = vi.fn<Load>().mockResolvedValue(ALMOST);
    const { result, rerender } = renderHook(
      ({ load }) =>
        usePolledState({ initial: QUEUED, load, isDone, intervalMs: 2000 }),
      { initialProps: { load: oldLoad } },
    );
    rerender({ load: newLoad });

    await settle(() => result.current.refresh());

    expect(oldLoad).toHaveBeenCalledTimes(0);
    expect(newLoad).toHaveBeenCalledTimes(1);
  });

  it("asks the newest isDone about an answer that was on its way", async () => {
    const slow = deferred();
    const load = vi.fn<Load>().mockReturnValue(slow.promise);
    const { result, rerender } = renderHook(
      ({ doneAt }) =>
        usePolledState({
          initial: QUEUED,
          load,
          isDone: (work: Work) => work.progress >= doneAt,
          intervalMs: 2000,
        }),
      { initialProps: { doneAt: 100 } },
    );
    await advance(2000);

    rerender({ doneAt: 50 });
    await settle(() => slow.resolve(HALF));
    await advance(60_000);

    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });

  it("keeps the loaded state when the initial value changes", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result, rerender } = renderHook(
      ({ initial }) =>
        usePolledState({ initial, load, isDone, intervalMs: 2000 }),
      { initialProps: { initial: QUEUED } },
    );
    await advance(2000);

    rerender({ initial: ALMOST });

    expect(result.current.state).toEqual({ status: "running", progress: 50 });
  });
});

describe("usePolledState lifetime", () => {
  it("runs one loop and still takes answers under StrictMode", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result } = renderHook(
      () => usePolledState({ initial: QUEUED, load, isDone, intervalMs: 2000 }),
      { reactStrictMode: true },
    );

    await advance(2000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 50 });
    await advance(2000);
    expect(load).toHaveBeenCalledTimes(2);

    await changeTab("hidden");
    await changeTab("visible");
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("makes no call after the component goes away", async () => {
    const load = vi.fn<Load>().mockResolvedValue(HALF);
    const { result, unmount } = renderPolledState(load);
    await advance(1000);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    await changeTab("hidden");
    await changeTab("visible");
    await settle(() => result.current.refresh());

    expect(load).toHaveBeenCalledTimes(0);
  });

  it("no longer follows the tab after the component went away", async () => {
    const { unmount } = renderPolledState(vi.fn<Load>());
    const readHidden = vi.fn(() => false);

    unmount();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: readHidden,
    });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(readHidden).not.toHaveBeenCalled();
  });

  it("ignores an answer that arrives after the component went away", async () => {
    const slow = deferred();
    const load = vi.fn<Load>().mockReturnValue(slow.promise);
    const { result, unmount } = renderPolledState(load);
    await advance(2000);

    unmount();
    await settle(() => slow.resolve(HALF));

    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: "running", progress: 0 });
  });

  it("ignores a failure that arrives after the component went away", async () => {
    const slow = deferred();
    const load = vi.fn<Load>().mockReturnValue(slow.promise);
    const { unmount } = renderPolledState(load);
    await advance(2000);

    unmount();
    await settle(() => slow.reject(new Error("offline")));

    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
