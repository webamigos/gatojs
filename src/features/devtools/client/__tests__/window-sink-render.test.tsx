import { act, render } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { createEntryStore, type EntryStore } from "../../contracts/entry-store";

const load = async () => {
  vi.resetModules();
  const { installWindowSink } = await import("../window-sink");
  return installWindowSink;
};

const flushMicrotasks = () =>
  new Promise<void>((resolve) => queueMicrotask(resolve));

const slotOf = (entry: DevtoolsEntry) => (entry.data as { slot?: string }).slot;

function Console({ store }: { store: EntryStore }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot);
  return (
    <output data-testid="console">
      {`${snapshot.entries.length}:${snapshot.entries.map(slotOf).sort().join(",")}`}
    </output>
  );
}

function Sidebar() {
  devtoolsProbe.record("slot", () => ({ slot: "a" }));
  devtoolsProbe.record("slot", () => ({ slot: "b" }));
  return <nav>sidebar</nav>;
}

function Page({
  store,
  withSidebar,
}: {
  store: EntryStore;
  withSidebar: boolean;
}) {
  return (
    <>
      <Console store={store} />
      {withSidebar ? <Sidebar /> : null}
    </>
  );
}

afterEach(() => {
  removeDevtoolsSink();
  vi.restoreAllMocks();
});

describe("window sink during render", () => {
  it("does not update the console while another component is rendering", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const view = render(<Page store={store} withSidebar={false} />);
    expect(view.getByTestId("console").textContent).toBe("0:");

    view.rerender(<Page store={store} withSidebar />);
    await act(async () => {});

    const messages = consoleError.mock.calls.map((call) =>
      call.map(String).join(" "),
    );
    expect(
      messages.filter((message) =>
        message.includes("Cannot update a component"),
      ),
    ).toEqual([]);
    expect(view.getByTestId("console").textContent).toBe("2:a,b");
  });

  it("keeps browser records in the snapshot right after recording", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);

    devtoolsProbe.record("slot", () => ({ slot: "a" }));

    expect(store.snapshot().entries.map(slotOf)).toEqual(["a"]);
  });

  it("notifies subscribers of browser records after a microtask, not inside record", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);
    const listener = vi.fn();
    store.subscribe(listener);

    devtoolsProbe.record("slot", () => ({ slot: "a" }));
    devtoolsProbe.record("slot", () => ({ slot: "b" }));
    const calledDuringRecord = listener.mock.calls.length;
    await flushMicrotasks();

    expect(calledDuringRecord).toBe(0);
    expect(listener.mock.calls.length).toBeGreaterThan(0);
  });

  it("delivers browser records to onAppend after a microtask, in recording order", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);
    const received: DevtoolsEntry[][] = [];
    store.onAppend((entries) => {
      received.push(entries);
    });

    devtoolsProbe.record("slot", () => ({ slot: "a" }));
    devtoolsProbe.record("slot", () => ({ slot: "b" }));
    const receivedDuringRecord = received.length;
    await flushMicrotasks();

    expect(receivedDuringRecord).toBe(0);
    expect(received.flat().map(slotOf)).toEqual(["a", "b"]);
  });

  it("delivers records made in a later tick too, without dropping any", async () => {
    const installWindowSink = await load();
    const store = createEntryStore({ maxEntries: 50 });
    installWindowSink(store);
    const received: DevtoolsEntry[][] = [];
    store.onAppend((entries) => {
      received.push(entries);
    });

    devtoolsProbe.record("slot", () => ({ slot: "a" }));
    await flushMicrotasks();
    devtoolsProbe.record("slot", () => ({ slot: "b" }));
    devtoolsProbe.record("slot", () => ({ slot: "c" }));
    await flushMicrotasks();

    expect(received.flat().map(slotOf)).toEqual(["a", "b", "c"]);
  });

  it("still notifies subscribers synchronously for server-streamed appends", () => {
    const store = createEntryStore({ maxEntries: 50 });
    const listener = vi.fn();
    const received: DevtoolsEntry[][] = [];
    store.subscribe(listener);
    store.onAppend((entries) => {
      received.push(entries);
    });

    store.append([
      {
        seq: 1,
        at: "2026-12-11T09:00:00.000Z",
        session: "s1",
        requestId: null,
        page: null,
        kind: "command",
        module: null,
        durationMs: null,
        data: { slot: "server" },
      },
    ]);

    expect(listener.mock.calls.length).toBe(1);
    expect(received.flat().map(slotOf)).toEqual(["server"]);
  });
});
