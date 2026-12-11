import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { devtoolsEntryStore } from "../entry-store-instance";
import { DevConsolePopout } from "../popout";
import { useEntries } from "../use-entries";
import en from "../messages/en.json";

vi.mock("next/navigation", () => ({ usePathname: () => "/gato-devtools" }));

vi.mock("../tabs", () => {
  function CommandsProbe() {
    const entries = useEntries();
    return (
      <ul data-testid="probe-entries">
        {entries.map((item) => (
          <li key={item.seq}>{String(item.seq)}</li>
        ))}
      </ul>
    );
  }
  function EventsProbe() {
    return <p>events-body</p>;
  }
  return {
    CORE_TABS: [
      {
        id: "commands",
        component: CommandsProbe,
        errorCount: (entries: unknown[]) => entries.length,
      },
      { id: "events", component: EventsProbe },
    ],
  };
});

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

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  closed = false;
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
    if (type === "message") {
      this.listeners = this.listeners.filter((l) => l !== listener);
    }
  }
  postMessage() {}
  close() {
    this.closed = true;
  }
  emit(data: unknown) {
    for (const listener of [...this.listeners]) {
      listener({ data });
    }
  }
}

const entry = (seq: number): DevtoolsEntry => ({
  seq,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: "/pl/users",
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
});

const fetchMock = vi.fn();

const mount = () =>
  render(
    <TestIntlProvider locale="en" messages={en}>
      <DevConsolePopout targetEnv="local" locale="en" />
    </TestIntlProvider>,
  );

const shown = () =>
  Array.from(screen.getByTestId("probe-entries").querySelectorAll("li")).map(
    (item) => item.textContent,
  );

const append = (...entries: DevtoolsEntry[]) =>
  act(() => devtoolsEntryStore.append(entries));

const stored = () =>
  JSON.parse(window.localStorage.getItem("gato.devtools.v1") ?? "null");

const tab = (name: string) => screen.getByRole("tab", { name });

beforeEach(() => {
  FakeEventSource.instances = [];
  FakeBroadcastChannel.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: fetchMock,
  });
  window.localStorage.clear();
  devtoolsEntryStore.reset("e1");
  devtoolsEntryStore.clear();
});

afterEach(() => {
  cleanup();
  removeDevtoolsSink();
  vi.unstubAllGlobals();
});

describe("pop-out marker", () => {
  it("keeps its display name for the production bundle check", () => {
    expect(DevConsolePopout.displayName).toBe(
      "__GATO_DEVTOOLS_CLIENT_POPOUT__",
    );
  });
});

describe("pop-out tabs", () => {
  it("starts on the commands tab", () => {
    mount();

    expect(tab("Commands").getAttribute("aria-selected")).toBe("true");
    expect(tab("Events").getAttribute("aria-selected")).toBe("false");
    expect(screen.getByTestId("probe-entries")).toBeTruthy();
  });

  it("switches to another tab on click and remembers it", () => {
    mount();

    fireEvent.click(tab("Events"));

    expect(tab("Events").getAttribute("aria-selected")).toBe("true");
    expect(tab("Commands").getAttribute("aria-selected")).toBe("false");
    expect(screen.getByText("events-body")).toBeTruthy();
    expect(screen.queryByTestId("probe-entries")).toBeNull();
    expect(stored().activeTab).toBe("events");
  });

  it("opens the stored tab", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      JSON.stringify({ activeTab: "events" }),
    );

    mount();

    expect(tab("Events").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("events-body")).toBeTruthy();
  });

  it("falls back to commands when the stored tab does not exist", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      JSON.stringify({ activeTab: "bogus" }),
    );

    mount();

    expect(tab("Commands").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("probe-entries")).toBeTruthy();
  });

  it("shows the settings tab instead of a core tab", () => {
    mount();

    fireEvent.click(tab("Settings"));

    expect(tab("Settings").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("Keyboard shortcut")).toBeTruthy();
    expect(screen.queryByTestId("probe-entries")).toBeNull();
    expect(screen.queryByText("events-body")).toBeNull();
  });

  it("returns from settings to a core tab", () => {
    mount();
    fireEvent.click(tab("Settings"));

    fireEvent.click(tab("Commands"));

    expect(screen.getByTestId("probe-entries")).toBeTruthy();
    expect(screen.queryByLabelText("Keyboard shortcut")).toBeNull();
  });

  it("badges a tab with its error count", () => {
    mount();

    append(entry(1), entry(2));

    expect(tab("Commands, 2 errors")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Events" })).toBeTruthy();
  });

  it("shows no badge without errors", () => {
    mount();

    expect(tab("Commands")).toBeTruthy();
  });
});

describe("pop-out settings", () => {
  it("resets the shortcut to the default and stores it", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      JSON.stringify({ activeTab: "settings", shortcut: "Alt+K" }),
    );
    mount();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    expect(stored().shortcut).toBe("Alt+Shift+G");
    expect(
      (screen.getByLabelText("Keyboard shortcut") as HTMLInputElement).value,
    ).toBe("Alt+Shift+G");
  });

  it("stores the this-page-only switch", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      JSON.stringify({ activeTab: "settings" }),
    );
    mount();

    fireEvent.click(screen.getByRole("switch", { name: "This page only" }));

    expect(stored().thisPageOnly).toBe(true);
    expect(
      screen
        .getByRole("switch", { name: "This page only" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("ignores the hide-button switch", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      JSON.stringify({ activeTab: "settings" }),
    );
    mount();

    fireEvent.click(
      screen.getByRole("switch", { name: "Hide the floating button" }),
    );

    expect(
      screen
        .getByRole("switch", { name: "Hide the floating button" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });
});

describe("pop-out pause and clear", () => {
  it("freezes the view while paused and catches up on resume", () => {
    mount();
    append(entry(1), entry(2));

    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    append(entry(3));

    expect(shown()).toEqual(["1", "2"]);
    expect(screen.queryByRole("button", { name: "Pause view" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Resume view" }));

    expect(shown()).toEqual(["1", "2", "3"]);
    expect(screen.getByRole("button", { name: "Pause view" })).toBeTruthy();

    append(entry(4));

    expect(shown()).toEqual(["1", "2", "3", "4"]);
  });

  it("freezes an empty view too", () => {
    mount();

    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    append(entry(1));

    expect(shown()).toEqual([]);
  });

  it("shows new entries live when not paused", () => {
    mount();

    append(entry(1));
    append(entry(2));

    expect(shown()).toEqual(["1", "2"]);
  });

  it("clears the server and the store", async () => {
    mount();
    append(entry(1), entry(2));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/gato/devtools/entries", {
      method: "DELETE",
    });
    expect(shown()).toEqual([]);
    expect(devtoolsEntryStore.snapshot().entries).toEqual([]);
    append(entry(3));
    expect(shown()).toEqual(["3"]);
  });

  it("keeps the entries when the server refuses to clear", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    mount();
    append(entry(1));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });

    expect(shown()).toEqual(["1"]);
    expect(devtoolsEntryStore.snapshot().entries).toHaveLength(1);
  });

  it("empties a paused view on clear and stays paused", async () => {
    mount();
    append(entry(1), entry(2));
    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });
    append(entry(3));

    expect(shown()).toEqual([]);
    expect(screen.getByRole("button", { name: "Resume view" })).toBeTruthy();
  });
});

describe("pop-out channel lifecycle", () => {
  it("appends a valid message of the current epoch once", () => {
    mount();
    const slot = { ...entry(-1), kind: "slot" };

    act(() => {
      FakeBroadcastChannel.instances[0]?.emit({
        v: 1,
        epoch: "e1",
        entry: slot,
      });
    });

    expect(devtoolsEntryStore.snapshot().entries).toEqual([slot]);
  });

  it("closes the channel and the stream on unmount and stops listening", async () => {
    const { unmount } = mount();
    await waitFor(() =>
      expect(FakeEventSource.instances.length).toBeGreaterThan(0),
    );
    expect(FakeBroadcastChannel.instances).toHaveLength(1);
    const channel = FakeBroadcastChannel.instances[0];
    expect(channel?.closed).toBe(false);
    expect(FakeEventSource.instances.every((s) => !s.closed)).toBe(true);

    unmount();

    expect(channel?.closed).toBe(true);
    expect(channel?.listeners).toEqual([]);
    expect(FakeEventSource.instances.every((s) => s.closed)).toBe(true);
  });

  it("renders without BroadcastChannel support", () => {
    vi.stubGlobal("BroadcastChannel", undefined);

    mount();

    expect(tab("Commands")).toBeTruthy();
    expect(FakeBroadcastChannel.instances).toEqual([]);
  });
});
