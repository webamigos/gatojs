import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { createEntryStore } from "../../contracts/entry-store";

const load = async () => {
  vi.resetModules();
  const { installWindowSink } = await import("../window-sink");
  return installWindowSink;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));
  window.history.pushState({}, "", "/pl/users");
});

afterEach(() => {
  removeDevtoolsSink();
  vi.useRealTimers();
});

describe("window sink", () => {
  it("puts a slot record into the store with redacted data", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({
      slot: "dashboard.widgets",
      apiKey: "k-123",
      contributions: [{ id: "a", rendered: true, reason: null }],
    }));

    expect(store.snapshot().entries).toEqual([
      {
        seq: -1,
        at: "2026-12-11T10:00:00.000Z",
        session: null,
        requestId: null,
        page: "/pl/users",
        kind: "slot",
        module: null,
        durationMs: null,
        data: {
          slot: "dashboard.widgets",
          apiKey: "[REDACTED]",
          contributions: [{ id: "a", rendered: true, reason: null }],
        },
      },
    ]);
  });

  it("redacts secrets nested in arrays", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);

    devtoolsProbe.record("override", () => ({
      handle: "x",
      list: [{ password: "hunter2", name: "Ann" }],
    }));

    expect(store.snapshot().entries[0].data).toEqual({
      handle: "x",
      list: [{ password: "[REDACTED]", name: "Ann" }],
    });
  });

  it("numbers browser records -1, -2, ... and never moves lastSeq", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    store.append([{ ...baseEntry(1) }, { ...baseEntry(2) }]);
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({ slot: "a" }));
    devtoolsProbe.record("slot", () => ({ slot: "b" }));

    const snapshot = store.snapshot();
    expect(
      snapshot.entries.map((item) => item.seq).sort((a, b) => a - b),
    ).toEqual([-2, -1, 1, 2]);
    expect(snapshot.lastSeq).toBe(2);
  });

  it("takes the page from the current location", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);

    window.history.pushState({}, "", "/en/accounts?tab=1");
    devtoolsProbe.record("slot", () => ({ slot: "a" }));

    expect(store.snapshot().entries[0].page).toBe("/en/accounts");
  });

  it("stamps each record with the time it was recorded", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({ slot: "a" }));
    vi.setSystemTime(new Date("2026-12-11T10:00:05.000Z"));
    devtoolsProbe.record("slot", () => ({ slot: "b" }));

    expect(
      store
        .snapshot()
        .entries.map((item) => item.at)
        .sort(),
    ).toEqual(["2026-12-11T10:00:00.000Z", "2026-12-11T10:00:05.000Z"]);
  });

  it("is active while installed and inactive after uninstall", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    expect(devtoolsProbe.isActive()).toBe(false);

    const uninstall = installWindowSink(store);
    expect(devtoolsProbe.isActive()).toBe(true);

    uninstall();
    expect(devtoolsProbe.isActive()).toBe(false);
  });

  it("builds nothing and records nothing after uninstall", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    const uninstall = installWindowSink(store);
    uninstall();
    const build = vi.fn(() => ({ slot: "a" }));

    devtoolsProbe.record("slot", build);

    expect(build).not.toHaveBeenCalled();
    expect(store.snapshot().entries).toEqual([]);
  });

  it("does not change the data object the caller passed", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);
    const data = { slot: "a", token: "t-1" };

    devtoolsProbe.record("slot", () => data);

    expect(data).toEqual({ slot: "a", token: "t-1" });
  });
});

const baseEntry = (seq: number) => ({
  seq,
  at: "2026-12-11T09:00:00.000Z",
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
});
