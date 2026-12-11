import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { devtoolsEntryStore } from "../entry-store-instance";
import { DevConsolePopout } from "../popout";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  closed = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  listeners: ((event: { data: unknown }) => void)[] = [];
  constructor(public name: string) {
    FakeBroadcastChannel.instances.push(this);
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    if (type === "message") {
      this.listeners.push(listener);
    }
  }
  removeEventListener(
    type: string,
    listener: (event: { data: unknown }) => void,
  ) {
    this.listeners = this.listeners.filter((l) => l !== listener);
  }
  postMessage() {}
  close() {
    this.closed = true;
  }
  emit(data: unknown) {
    this.onmessage?.({ data });
    for (const listener of this.listeners) {
      listener({ data });
    }
  }
}

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  closed = false;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener() {}
  close() {
    this.closed = true;
  }
}

const slotEntry = {
  seq: -4,
  at: "2026-12-11T10:00:00.000Z",
  session: null,
  requestId: null,
  page: "/pl/users",
  kind: "slot",
  module: null,
  durationMs: null,
  data: { slot: "dashboard.widgets" },
};

const channel = () => FakeBroadcastChannel.instances[0] as FakeBroadcastChannel;

const mount = (locale: "en" | "pl" = "en") =>
  render(
    <TestIntlProvider locale={locale} messages={locale === "en" ? en : pl}>
      <DevConsolePopout targetEnv="local" locale={locale} />
    </TestIntlProvider>,
  );

beforeEach(() => {
  FakeBroadcastChannel.instances = [];
  FakeEventSource.instances = [];
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 200 })),
  );
  window.localStorage.clear();
  devtoolsEntryStore.reset("e1");
  devtoolsEntryStore.clear();
});

afterEach(() => {
  cleanup();
  removeDevtoolsSink();
  vi.unstubAllGlobals();
});

describe("DevConsolePopout", () => {
  it("renders the console tabs in a full window", () => {
    mount();

    expect(
      screen.getByRole("tablist", { name: "Dev console sections" }),
    ).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Commands" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Settings" })).toBeTruthy();
  });

  it("renders translated tabs for pl", () => {
    mount("pl");

    expect(screen.getByRole("tab", { name: "Komendy" })).toBeTruthy();
  });

  it("opens its own event stream", async () => {
    mount();

    await waitFor(() =>
      expect(
        FakeEventSource.instances.some((source) =>
          source.url.startsWith("/api/gato/devtools/stream"),
        ),
      ).toBe(true),
    );
  });

  it("listens on the gato-devtools channel", () => {
    mount();

    expect(FakeBroadcastChannel.instances.map((c) => c.name)).toEqual([
      "gato-devtools",
    ]);
  });

  it("puts a client slot entry posted by the app tab into the store", () => {
    mount();

    act(() => {
      channel().emit({ v: 1, epoch: "e1", entry: slotEntry });
    });

    expect(devtoolsEntryStore.snapshot().entries).toEqual([slotEntry]);
  });

  it("ignores a message of another epoch", () => {
    mount();

    act(() => {
      channel().emit({ v: 1, epoch: "e2", entry: slotEntry });
    });

    expect(devtoolsEntryStore.snapshot().entries).toEqual([]);
  });

  it("ignores malformed and foreign messages", () => {
    mount();

    act(() => {
      channel().emit(null);
      channel().emit("slot");
      channel().emit({ v: 2, epoch: "e1", entry: slotEntry });
      channel().emit({ v: 1, epoch: "e1", entry: { seq: "x" } });
    });

    expect(devtoolsEntryStore.snapshot().entries).toEqual([]);
  });

  it("closes the channel and the stream when it unmounts", async () => {
    const { unmount } = mount();
    await waitFor(() =>
      expect(FakeEventSource.instances.length).toBeGreaterThan(0),
    );
    expect(FakeBroadcastChannel.instances).toHaveLength(1);
    expect(channel().closed).toBe(false);

    unmount();

    expect(channel().closed).toBe(true);
    expect(FakeEventSource.instances.every((source) => source.closed)).toBe(
      true,
    );
  });
});
