// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { createEntryStore } from "../entry-store";

const IN_FRAME = { notify: "frame" } as const;

const FIFTY = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
  23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41,
  42, 43, 44, 45, 46, 47, 48, 49, 50,
];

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

const setup = () => {
  const store = createEntryStore({ maxEntries: 100 });
  const listener = vi.fn();
  const appended: number[] = [];
  store.subscribe(listener);
  store.onAppend((entries) => {
    appended.push(...entries.map((item) => item.seq));
  });
  const stored = () => store.snapshot().entries.map((item) => item.seq);
  return { store, listener, appended, stored };
};

const setHidden = (hidden: boolean) =>
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: hidden,
  });

const neverRunFrames = () =>
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 1),
  );

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(document, "hidden");
});

describe("entries that wait for the next frame", () => {
  it("tells subscribers once about 50 entries of one task", () => {
    const { store, listener, appended, stored } = setup();

    for (const seq of FIFTY) {
      store.append([entry(seq)], IN_FRAME);
    }
    expect(listener).not.toHaveBeenCalled();
    expect(appended).toEqual([]);
    vi.advanceTimersToNextFrame();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(appended).toEqual(FIFTY);
    expect(stored()).toEqual(FIFTY);
  });

  it("tells subscribers once per frame and not again from the fallback timer", () => {
    const { store, listener, appended } = setup();

    store.append([entry(1)], IN_FRAME);
    store.append([entry(2)], IN_FRAME);
    vi.advanceTimersToNextFrame();
    expect(listener).toHaveBeenCalledTimes(1);
    store.append([entry(3)], IN_FRAME);
    vi.advanceTimersToNextFrame();
    expect(listener).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1000);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(appended).toEqual([1, 2, 3]);
  });

  it("gives the notified subscriber a snapshot with every waiting entry", () => {
    const { store } = setup();
    const seen: number[][] = [];
    store.subscribe(() => {
      seen.push(store.snapshot().entries.map((item) => item.seq));
    });

    store.append([entry(1)], IN_FRAME);
    store.append([entry(2)], IN_FRAME);
    vi.advanceTimersToNextFrame();

    expect(seen).toEqual([[1, 2]]);
  });

  it("keeps the same snapshot reference until the notification", () => {
    const { store } = setup();
    store.append([entry(1)]);
    const before = store.snapshot();

    store.append([entry(2)], IN_FRAME);
    store.append([entry(3)], IN_FRAME);

    expect(store.snapshot()).toBe(before);
    expect(before.entries.map((item) => item.seq)).toEqual([1]);
    vi.advanceTimersToNextFrame();
    const after = store.snapshot();
    expect(after).not.toBe(before);
    expect(store.snapshot()).toBe(after);
    expect(after.lastSeq).toBe(3);
    expect(after.counts).toEqual({ command: 3 });
    expect(before.entries.map((item) => item.seq)).toEqual([1]);
  });

  it("does not store or report a repeated waiting entry twice", () => {
    const { store, appended, stored } = setup();

    store.append([entry(1)], IN_FRAME);
    store.append([entry(1), entry(2)], IN_FRAME);
    vi.advanceTimersToNextFrame();

    expect(stored()).toEqual([1, 2]);
    expect(appended).toEqual([1, 2]);
  });

  it("does not notify about a batch of only known entries", () => {
    const { store, listener } = setup();
    store.append([entry(1)]);
    listener.mockClear();

    store.append([entry(1)], IN_FRAME);
    vi.advanceTimersByTime(1000);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("waiting entries without animation frames", () => {
  it("arrive after 100 ms in a hidden tab", () => {
    neverRunFrames();
    setHidden(true);
    const { store, listener, appended, stored } = setup();

    store.append([entry(1)], IN_FRAME);
    store.append([entry(2)], IN_FRAME);
    vi.advanceTimersByTime(99);
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(appended).toEqual([1, 2]);
    expect(stored()).toEqual([1, 2]);
  });

  it("arrive when the tab is hidden after the frame was requested", () => {
    neverRunFrames();
    const { store, listener, stored } = setup();

    store.append([entry(1)], IN_FRAME);
    setHidden(true);
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(100);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual([1]);
  });

  it("arrive after 100 ms where requestAnimationFrame does not exist", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const { store, listener, stored } = setup();

    store.append([entry(1)], IN_FRAME);
    vi.advanceTimersByTime(99);
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual([1]);
  });
});

describe("store changes while entries wait", () => {
  it("clear notifies at once and the waiting entries never come back", () => {
    const { store, listener, appended, stored } = setup();
    store.append([entry(1)]);
    store.append([entry(2)], IN_FRAME);
    listener.mockClear();

    store.clear();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual([]);
    appended.length = 0;
    vi.advanceTimersByTime(1000);

    expect(stored()).toEqual([]);
    expect(appended).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("clear keeps the cursor past the waiting entries", () => {
    const { store, stored } = setup();
    store.append([entry(1), entry(2)], IN_FRAME);

    store.clear();

    expect(store.snapshot().lastSeq).toBe(2);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual([]);
  });

  it("reset notifies at once and the waiting entries never come back", () => {
    const { store, listener, appended, stored } = setup();
    store.append([entry(1)], IN_FRAME);
    store.append([entry(2)], IN_FRAME);

    store.reset("e2");
    expect(listener).toHaveBeenCalledTimes(1);
    appended.length = 0;
    vi.advanceTimersByTime(1000);

    expect(stored()).toEqual([]);
    expect(appended).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.snapshot().epoch).toBe("e2");
    expect(store.snapshot().lastSeq).toBe(0);
  });

  it.each([
    ["clear", 3],
    ["reset", 1],
  ] as const)(
    "takes an entry that arrives in the same frame after %s",
    (action, nextSeq) => {
      const { store, listener, stored } = setup();
      store.append([entry(1), entry(2)], IN_FRAME);
      store[action]("e2");
      listener.mockClear();

      store.append([entry(nextSeq)], IN_FRAME);
      vi.advanceTimersByTime(1000);

      expect(stored()).toEqual([nextSeq]);
      expect(listener).toHaveBeenCalledTimes(1);
    },
  );

  it("adoptEpoch notifies at once and loses no waiting entry", () => {
    const { store, listener, appended, stored } = setup();
    store.append([entry(1), entry(2)], IN_FRAME);

    store.adoptEpoch("e1");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.snapshot().epoch).toBe("e1");
    vi.advanceTimersByTime(1000);

    expect(stored()).toEqual([1, 2]);
    expect(appended).toEqual([1, 2]);
  });

  it("an immediate append brings the waiting entries with it, each once", () => {
    const { store, listener, appended, stored } = setup();
    store.append([entry(1), entry(2)], IN_FRAME);

    store.append([entry(1), entry(2), entry(3)]);
    expect(listener).toHaveBeenCalled();
    expect(stored()).toEqual([1, 2, 3]);
    vi.advanceTimersByTime(1000);

    expect(stored()).toEqual([1, 2, 3]);
    expect([...appended].sort()).toEqual([1, 2, 3]);
  });

  it("a microtask append still arrives in the microtask", async () => {
    const { store, listener, appended, stored } = setup();
    store.append([entry(1)], IN_FRAME);

    store.append([entry(-1)], { notify: "microtask" });
    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();

    expect(listener).toHaveBeenCalled();
    expect(stored()).toContain(-1);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual([-1, 1]);
    expect([...appended].sort()).toEqual([-1, 1]);
  });
});

describe("append without the frame option", () => {
  it.each([undefined, {}, { notify: "now" }] as const)(
    "notifies at once with options %j",
    (options) => {
      const { store, listener, appended, stored } = setup();

      store.append([entry(1)], options);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(appended).toEqual([1]);
      expect(stored()).toEqual([1]);
    },
  );
});
