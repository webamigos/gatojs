// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { createEntryStore } from "../../contracts/entry-store";
import { connectDevtoolsStream } from "../stream-client";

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

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  listeners = new Map<string, ((event: { data?: string }) => void)[]>();
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: { data?: string }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {}
  emit(type: string, data: unknown = {}) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: JSON.stringify(data) });
    }
  }
}

const connect = (
  store = createEntryStore({ maxEntries: 100 }),
  polled: DevtoolsEntry[] = [],
) => {
  const polls: string[] = [];
  const connection = connectDevtoolsStream({
    fetch: async (url, init) => {
      if (init?.method !== "POST") {
        polls.push(url);
      }
      return new Response(JSON.stringify({ epoch: "e1", entries: polled }));
    },
    EventSource: FakeEventSource,
    store,
    onStatus: () => undefined,
  });
  const listener = vi.fn();
  const appended: number[] = [];
  store.subscribe(listener);
  store.onAppend((entries) => {
    appended.push(...entries.map((item) => item.seq));
  });
  const stored = () => store.snapshot().entries.map((item) => item.seq);
  return { store, connection, listener, appended, stored, polls };
};

const settle = () => vi.advanceTimersByTimeAsync(0);
const stream = (index = 0) => FakeEventSource.instances[index];

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("stream entries in groups", () => {
  it("reach subscribers once per animation frame, all and in order", async () => {
    const { listener, appended, stored } = connect();
    await settle();

    stream().emit("entry", entry(1));
    stream().emit("entry", entry(2));
    stream().emit("entry", entry(3));
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersToNextFrame();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(appended).toEqual([1, 2, 3]);
    expect(stored()).toEqual([1, 2, 3]);
  });

  it("are not lost when the stream is closed before the frame", async () => {
    const { connection, appended, stored } = connect();
    await settle();
    stream().emit("entry", entry(1));
    stream().emit("entry", entry(2));

    connection.close();
    vi.advanceTimersByTime(100);

    expect(stored()).toEqual([1, 2]);
    expect(appended).toEqual([1, 2]);
  });

  it("do not come back after a reset event of a new epoch", async () => {
    const { store, stored } = connect();
    await settle();
    stream().emit("hello", { epoch: "e1" });
    stream().emit("entry", entry(1));

    stream().emit("reset", { epoch: "e2" });
    vi.advanceTimersByTime(100);

    expect(stored()).toEqual([]);
    expect(store.snapshot().epoch).toBe("e2");
    expect(store.snapshot().lastSeq).toBe(0);
  });

  it("move the cursor of a stream that opens before the frame", async () => {
    const { store, connection } = connect();
    await settle();
    stream().emit("entry", entry(1));
    stream().emit("entry", entry(2));

    connection.close();
    connect(store);
    for (const microtask of [1, 2, 3, 4, 5, 6, 7, 8]) {
      await Promise.resolve(microtask);
    }

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(stream(1).url).toBe("/api/gato/devtools/stream?since=2");
  });

  it("are polled from the last received entry and stored once", async () => {
    const { polls, appended, stored } = connect(undefined, [
      entry(2),
      entry(3),
    ]);
    await settle();
    stream().emit("entry", entry(1));
    stream().emit("entry", entry(2));

    stream().emit("error");
    await vi.advanceTimersByTimeAsync(2000);

    expect(polls).toEqual(["/api/gato/devtools/entries?since=2"]);
    expect(stored()).toEqual([1, 2, 3]);
    expect(appended).toEqual([1, 2, 3]);
  });
});
