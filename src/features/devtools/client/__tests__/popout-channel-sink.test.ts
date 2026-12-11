import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { createEntryStore } from "../../contracts/entry-store";
import { installWindowSink } from "../window-sink";

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  posted: unknown[] = [];
  closed = false;
  constructor(public name: string) {
    FakeBroadcastChannel.instances.push(this);
  }
  postMessage(message: unknown) {
    this.posted.push(message);
  }
  close() {
    this.closed = true;
  }
}

const allPosted = () => FakeBroadcastChannel.instances.flatMap((c) => c.posted);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));
  window.history.pushState({}, "", "/pl/users");
  FakeBroadcastChannel.instances = [];
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  removeDevtoolsSink();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("window sink channel poster", () => {
  it("posts a client record on the gato-devtools channel with the store epoch", () => {
    const store = createEntryStore({ maxEntries: 50 });
    store.adoptEpoch("e1");
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({ slot: "dashboard.widgets" }));

    expect(FakeBroadcastChannel.instances.map((c) => c.name)).toEqual([
      "gato-devtools",
    ]);
    expect(allPosted()).toEqual([
      {
        v: 1,
        epoch: "e1",
        entry: {
          seq: -1,
          at: "2026-12-11T10:00:00.000Z",
          session: null,
          requestId: null,
          page: "/pl/users",
          kind: "slot",
          module: null,
          durationMs: null,
          data: { slot: "dashboard.widgets" },
        },
      },
    ]);
  });

  it("posts the redacted data, never the raw one", () => {
    const store = createEntryStore({ maxEntries: 50 });
    store.adoptEpoch("e1");
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({ slot: "s", apiKey: "k-123" }));

    expect(JSON.stringify(allPosted())).not.toContain("k-123");
    expect(JSON.stringify(allPosted())).toContain("[REDACTED]");
  });

  it("posts nothing while the store has no epoch yet", () => {
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({ slot: "s" }));

    expect(allPosted()).toEqual([]);
    expect(store.snapshot().entries).toHaveLength(1);
  });

  it("keeps the local store working when BroadcastChannel is missing", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const store = createEntryStore({ maxEntries: 50 });
    store.adoptEpoch("e1");
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({ slot: "s" }));

    expect(store.snapshot().entries).toHaveLength(1);
  });

  it("stops posting and closes the channel after the sink is removed", () => {
    const store = createEntryStore({ maxEntries: 50 });
    store.adoptEpoch("e1");
    const remove = installWindowSink(store);

    remove();
    devtoolsProbe.record("slot", () => ({ slot: "s" }));

    expect(allPosted()).toEqual([]);
    expect(FakeBroadcastChannel.instances.every((c) => c.closed)).toBe(true);
  });

  it("removes the sink without throwing when BroadcastChannel is missing", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const store = createEntryStore({ maxEntries: 50 });
    store.adoptEpoch("e1");
    const remove = installWindowSink(store);

    expect(() => remove()).not.toThrow();
  });
});
