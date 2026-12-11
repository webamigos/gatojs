import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { devtoolsEntryStore } from "../entry-store-instance";
import { DevConsole } from "../dev-console";
import { DevConsolePopout } from "../popout";
import en from "../messages/en.json";
import {
  consoleButton,
  installConsoleEnvironment,
  openByClick,
  pressShortcut,
  region,
} from "./console-test-kit";

const route = vi.hoisted(() => ({ pathname: "/en/users" }));

vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

installConsoleEnvironment();

type FakePopup = { closed: boolean; focus: ReturnType<typeof vi.fn> };

const popup = (): FakePopup => ({ closed: false, focus: vi.fn() });

const stubOpen = (result: FakePopup | null) => {
  const open = vi.fn(() => result);
  vi.stubGlobal("open", open);
  return open;
};

const popOut = (container: HTMLElement, name: string) => {
  openByClick(container);
  fireEvent.click(screen.getByRole("button", { name }));
};

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  listeners: ((event: { data: unknown }) => void)[] = [];
  constructor(public name: string) {
    FakeBroadcastChannel.instances.push(this);
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    if (type === "message") {
      this.listeners.push(listener);
    }
  }
  removeEventListener() {}
  postMessage() {}
  close() {}
  emit(data: unknown) {
    for (const listener of [...this.listeners]) {
      listener({ data });
    }
  }
}

class FakeEventSource {
  constructor(public url: string) {}
  addEventListener() {}
  close() {}
}

const entryOf = (overrides: Record<string, unknown>) => ({
  seq: -1,
  at: "2026-12-11T10:00:00.000Z",
  session: null,
  requestId: null,
  page: null,
  kind: "slot",
  module: null,
  durationMs: null,
  data: {},
  ...overrides,
});

const mountPopout = () => {
  render(
    <TestIntlProvider locale="en" messages={en}>
      <DevConsolePopout targetEnv="local" locale="en" />
    </TestIntlProvider>,
  );
  return FakeBroadcastChannel.instances[0] as FakeBroadcastChannel;
};

const send = (channel: FakeBroadcastChannel, entry: unknown) =>
  act(() => channel.emit({ v: 1, epoch: "e1", entry }));

const stored = () => devtoolsEntryStore.snapshot().entries;

describe("focusing an open pop-out", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("focuses the stored window and does not open another one", () => {
    const win = popup();
    const open = stubOpen(win);
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    popOut(container, "Pop out the console");

    fireEvent.click(consoleButton(container) as HTMLElement);

    expect(open).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(1);
    expect(region()).toBeNull();
  });

  it("keeps focusing the same window on every further click", () => {
    const win = popup();
    const open = stubOpen(win);
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    popOut(container, "Pop out the console");

    fireEvent.click(consoleButton(container) as HTMLElement);
    fireEvent.click(consoleButton(container) as HTMLElement);

    expect(open).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(2);
  });

  it("opens a new window again after the pop-out was closed", () => {
    const win = popup();
    const open = stubOpen(win);
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    popOut(container, "Pop out the console");
    win.closed = true;
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    popOut(container, "Pop out the console");

    expect(open).toHaveBeenCalledTimes(2);
  });
});

describe("shortcut while popped out", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("focuses the pop-out window and keeps the docked panel closed", () => {
    const win = popup();
    const open = stubOpen(win);
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    popOut(container, "Pop out the console");

    pressShortcut();

    expect(win.focus).toHaveBeenCalledTimes(1);
    expect(region()).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("toggles the docked panel again once the pop-out is closed", () => {
    const win = popup();
    stubOpen(win);
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    popOut(container, "Pop out the console");
    win.closed = true;
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    pressShortcut();

    expect(region()).not.toBeNull();
    expect(win.focus).not.toHaveBeenCalled();
  });
});

describe("popped-out button marker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("shows an indicator named Popped out only while popped out", () => {
    stubOpen(popup());
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    expect(
      within(consoleButton(container) as HTMLElement).queryByLabelText(
        "Popped out",
      ),
    ).toBeNull();

    popOut(container, "Pop out the console");

    const button = consoleButton(container) as HTMLElement;
    expect(button.getAttribute("data-popped-out")).toBe("true");
    expect(within(button).getByLabelText("Popped out")).toBeTruthy();
  });

  it("names the indicator in polish", () => {
    stubOpen(popup());
    const { container } = render(<DevConsole targetEnv="local" locale="pl" />);

    popOut(container, "Wyświetl konsolę w osobnym oknie");

    expect(
      within(consoleButton(container) as HTMLElement).getByLabelText(
        "Otwarta w osobnym oknie",
      ),
    ).toBeTruthy();
  });

  it("renders a different button markup than the normal state", () => {
    stubOpen(popup());
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    const normal = (consoleButton(container) as HTMLElement).className;
    const normalHtml = (consoleButton(container) as HTMLElement).innerHTML;

    popOut(container, "Pop out the console");

    const button = consoleButton(container) as HTMLElement;
    expect(button.className !== normal || button.innerHTML !== normalHtml).toBe(
      true,
    );
    expect(button.innerHTML).not.toBe(normalHtml);
  });
});

describe("blocked pop-up notice region", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const noticeRegions = () =>
    within(region() as HTMLElement)
      .getAllByRole("status")
      .filter((node) => node.closest('[role="tabpanel"]') === null);

  it("is in the DOM and empty before anything is blocked", () => {
    stubOpen(popup());
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(noticeRegions()).toHaveLength(1);
    expect(noticeRegions()[0]?.textContent).toBe("");
  });

  it("is the same element that receives the english text when blocked", () => {
    stubOpen(null);
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    openByClick(container);
    const before = noticeRegions()[0];

    fireEvent.click(
      screen.getByRole("button", { name: "Pop out the console" }),
    );

    expect(noticeRegions()).toHaveLength(1);
    expect(noticeRegions()[0]).toBe(before);
    expect(noticeRegions()[0]?.textContent).toBe("Pop-up blocked");
  });

  it("says the polish text when blocked", () => {
    stubOpen(null);
    const { container } = render(<DevConsole targetEnv="local" locale="pl" />);
    openByClick(container);

    fireEvent.click(
      screen.getByRole("button", { name: "Wyświetl konsolę w osobnym oknie" }),
    );

    expect(noticeRegions()[0]?.textContent).toBe(
      "Wyskakujące okno zablokowane",
    );
  });
});

describe("pop-out receiver validation", () => {
  beforeEach(() => {
    route.pathname = "/gato-devtools";
    FakeBroadcastChannel.instances = [];
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    vi.stubGlobal("EventSource", FakeEventSource);
    window.localStorage.clear();
    devtoolsEntryStore.reset("e1");
    devtoolsEntryStore.clear();
  });

  afterEach(() => {
    route.pathname = "/en/users";
    cleanup();
    removeDevtoolsSink();
    vi.unstubAllGlobals();
  });

  it("re-applies redaction to a password the sender left in clear", () => {
    const channel = mountPopout();

    send(channel, entryOf({ data: { slot: "s", password: "hunter2" } }));

    expect(stored()).toHaveLength(1);
    expect(stored()[0]?.data).toEqual({ slot: "s", password: "[REDACTED]" });
    expect(JSON.stringify(stored())).not.toContain("hunter2");
  });

  it("redacts nested secrets too", () => {
    const channel = mountPopout();

    send(channel, entryOf({ data: { inner: { password: "hunter2" } } }));

    expect(JSON.stringify(stored())).not.toContain("hunter2");
    expect(JSON.stringify(stored())).toContain("[REDACTED]");
  });

  it("accepts every known entry kind", () => {
    const channel = mountPopout();
    const kinds = [
      "command",
      "event",
      "context",
      "permission",
      "query",
      "tenant-scope",
      "request",
      "log",
      "slot",
      "override",
    ];

    kinds.forEach((kind, index) =>
      send(channel, entryOf({ kind, seq: index + 1 })),
    );

    expect(
      stored()
        .map((item) => item.kind)
        .sort(),
    ).toEqual([
      "command",
      "context",
      "event",
      "log",
      "override",
      "permission",
      "query",
      "request",
      "slot",
      "tenant-scope",
    ]);
  });

  it("ignores an unknown kind without throwing", () => {
    const channel = mountPopout();

    expect(() => send(channel, entryOf({ kind: "bogus" }))).not.toThrow();

    expect(stored()).toEqual([]);
  });

  it.each([
    ["null", null],
    ["an array", []],
    ["a string", "text"],
    ["a number", 5],
    ["undefined", undefined],
  ])("ignores an entry whose data is %s without throwing", (_name, data) => {
    const channel = mountPopout();

    expect(() => send(channel, entryOf({ data }))).not.toThrow();

    expect(stored()).toEqual([]);
  });

  it("ignores a valid entry after invalid ones were dropped", () => {
    const channel = mountPopout();
    send(channel, entryOf({ kind: "bogus" }));
    send(channel, entryOf({ data: null }));

    send(channel, entryOf({ seq: -7, data: { slot: "ok" } }));

    expect(stored().map((item) => item.seq)).toEqual([-7]);
  });
});
