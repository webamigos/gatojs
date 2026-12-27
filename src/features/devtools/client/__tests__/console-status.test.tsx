import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { DevConsole } from "../dev-console";
import { devtoolsEntryStore } from "../entry-store-instance";
import {
  consoleButton,
  installConsoleEnvironment,
  openByClick,
  seedSettings,
} from "./console-test-kit";

installConsoleEnvironment();

const entry = (overrides: Partial<DevtoolsEntry>): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
  ...overrides,
});

const LATER = "2026-12-11T10:00:20.000Z";

const failedCommand = (seq: number, at = "2026-12-11T10:00:00.000Z") =>
  entry({ seq, at, kind: "command", data: { key: "a.b", success: false } });
const slowQuery = (seq: number, at = "2026-12-11T10:00:00.000Z") =>
  entry({
    seq,
    at,
    kind: "query",
    requestId: "r1",
    durationMs: 150,
    data: { sql: "SELECT 1", durationMs: 150, target: null },
  });
const okCommand = (seq: number) =>
  entry({ seq, kind: "command", data: { key: "a.b", success: true } });

const stubMatchMedia = (reducedMotion: boolean) => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reducedMotion && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
      onchange: null,
    }),
  });
};

const mount = (locale = "en") => {
  const rendered = render(<DevConsole targetEnv="local" locale={locale} />);
  return { ...rendered, button: () => consoleButton(rendered.container) };
};

const append = (...entries: DevtoolsEntry[]) =>
  act(() => devtoolsEntryStore.append(entries));

const pupil = (button: HTMLElement | null) =>
  button?.getAttribute("data-pupil");

beforeEach(() => {
  devtoolsEntryStore.reset("t1");
  devtoolsEntryStore.clear();
  stubMatchMedia(false);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T10:00:10.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("console button status dot", () => {
  it("shows no dot when there are no entries", () => {
    mount();

    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
    expect(screen.queryByRole("img", { name: "New hints" })).toBeNull();
  });

  it("shows no dot for entries that are neither errors nor hints", () => {
    devtoolsEntryStore.append([okCommand(1)]);
    mount();

    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
    expect(screen.queryByRole("img", { name: "New hints" })).toBeNull();
  });

  it("shows the error dot for a failed command nobody has seen", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    mount();

    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "New hints" })).toBeNull();
  });

  it("shows the hint dot for a slow query only", () => {
    devtoolsEntryStore.append([slowQuery(1)]);
    mount();

    expect(screen.getByRole("img", { name: "New hints" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
  });

  it("shows only the error dot when an error and a hint are both unseen", () => {
    devtoolsEntryStore.append([slowQuery(1), failedCommand(2)]);
    mount();

    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "New hints" })).toBeNull();
  });

  it("updates the dot when an entry arrives while the console is closed", () => {
    mount();
    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();

    append(failedCommand(1));

    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
  });

  it("clears the dot once the panel has been opened and closed", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { container } = mount();

    openByClick(container);
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(consoleButton(container)).not.toBeNull();
    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
  });

  it("counts entries that arrived while the panel was open as seen", () => {
    const { container } = mount();
    openByClick(container);
    append(failedCommand(1));

    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
  });

  it("shows the dot again for an error that arrives after the panel was seen", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    vi.setSystemTime(new Date(LATER));
    append(failedCommand(2, LATER));

    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
  });

  it("downgrades to the hint dot when only an old error was seen", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    vi.setSystemTime(new Date(LATER));
    append(slowQuery(2, LATER));

    expect(screen.getByRole("img", { name: "New hints" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
  });

  it("is not triggered by browser records with negative seqs of kind command", () => {
    mount();

    append(entry({ seq: -1, kind: "slot", session: null, data: {} }));

    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
    expect(screen.queryByRole("img", { name: "New hints" })).toBeNull();
  });

  it("labels the dots in Polish", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const first = mount("pl");

    expect(screen.getByRole("img", { name: "Nowe błędy" })).toBeTruthy();
    first.unmount();

    devtoolsEntryStore.reset("t2");
    devtoolsEntryStore.append([slowQuery(1)]);
    mount("pl");
    expect(screen.getByRole("img", { name: "Nowe podpowiedzi" })).toBeTruthy();
  });
});

describe("console button pupil", () => {
  it("is normal with no new entries", () => {
    const { button } = mount();

    expect(pupil(button())).toBe("normal");
  });

  it("is normal for entries that were there before mounting", () => {
    devtoolsEntryStore.append([okCommand(1)]);
    const { button } = mount();

    expect(pupil(button())).toBe("normal");
  });

  it("narrows for 300 ms when new entries arrive", () => {
    const { button } = mount();

    append(okCommand(1));
    expect(pupil(button())).toBe("narrow");

    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(pupil(button())).toBe("narrow");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(pupil(button())).toBe("normal");
  });

  it("narrows again for a later entry", () => {
    const { button } = mount();
    append(okCommand(1));
    act(() => {
      vi.advanceTimersByTime(300);
    });

    append(okCommand(2));

    expect(pupil(button())).toBe("narrow");
  });

  it("does not narrow under prefers-reduced-motion", () => {
    stubMatchMedia(true);
    const { button } = mount();

    append(okCommand(1));

    expect(pupil(button())).toBe("normal");
  });
});

describe("console lifecycle", () => {
  it("starts with a closed panel stored by an earlier session", () => {
    seedSettings({ open: false });
    mount();

    expect(screen.queryByRole("region")).toBeNull();
  });
});

describe("console button status by time", () => {
  it("lights the dot for a browser-side error with a negative seq", () => {
    mount();

    append(
      entry({
        seq: -1,
        session: null,
        kind: "log",
        data: { level: "error", message: "boom", attributes: {} },
      }),
    );

    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
  });

  it("counts entries that arrive while the panel is open as seen", () => {
    const { container } = mount();
    openByClick(container);
    vi.setSystemTime(new Date("2026-12-11T10:00:15.000Z"));
    append(failedCommand(1, "2026-12-11T10:00:15.000Z"));

    vi.setSystemTime(new Date("2026-12-11T10:00:16.000Z"));
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
  });

  it("is not suppressed by the seen marker after an epoch reset", () => {
    devtoolsEntryStore.append([
      failedCommand(1),
      failedCommand(2),
      failedCommand(10),
    ]);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));
    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();

    vi.setSystemTime(new Date(LATER));
    act(() => devtoolsEntryStore.reset("t2"));
    append(failedCommand(1, LATER));

    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
  });
});

describe("console button description", () => {
  const description = (button: HTMLElement | null) => {
    const id = button?.getAttribute("aria-describedby");
    return id ? document.getElementById(id)?.textContent : undefined;
  };

  it("has no description without a status", () => {
    const { button } = mount();

    expect(button()?.hasAttribute("aria-describedby")).toBe(false);
  });

  it("describes an error status", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { button } = mount();

    expect(description(button())).toBe("New errors");
  });

  it("describes a hint status", () => {
    devtoolsEntryStore.append([slowQuery(1)]);
    const { button } = mount();

    expect(description(button())).toBe("New hints");
  });

  it("describes the status in Polish", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { button } = mount("pl");

    expect(description(button())).toBe("Nowe błędy");
  });

  it("drops the description when the status clears", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { container, button } = mount();

    openByClick(container);
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(button()?.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("stream while the console is mounted", () => {
  class FakeEventSource {
    static instances: FakeEventSource[] = [];
    closed = false;
    listeners = new Map<string, ((event: { data?: string }) => void)[]>();
    constructor(public url: string) {
      FakeEventSource.instances.push(this);
    }
    addEventListener(
      type: string,
      listener: (event: { data?: string }) => void,
    ) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    close() {
      this.closed = true;
    }
    emit(type: string, data: unknown) {
      for (const listener of this.listeners.get(type) ?? []) {
        listener({ data: JSON.stringify(data) });
      }
    }
  }

  beforeEach(() => {
    FakeEventSource.instances = [];
    Object.defineProperty(window, "EventSource", {
      configurable: true,
      writable: true,
      value: FakeEventSource,
    });
    Object.defineProperty(window, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn(
        async () =>
          new Response(JSON.stringify({ epoch: "e1" }), { status: 200 }),
      ),
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, "EventSource");
  });

  it("connects with the panel closed and lights the dot from a streamed error", async () => {
    mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0].url).toBe(
      "/api/gato/devtools/stream?since=0",
    );

    act(() =>
      FakeEventSource.instances[0].emit(
        "entry",
        failedCommand(1, "2026-12-11T10:00:30.000Z"),
      ),
    );
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
  });

  it("closes the stream when the console unmounts", async () => {
    const { unmount } = mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    unmount();

    expect(FakeEventSource.instances[0].closed).toBe(true);
  });
});

describe("console unseen reset on open", () => {
  it("shows the dot, then no dot after opening and closing by click", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { container } = mount();
    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();

    openByClick(container);
    expect(screen.getByRole("region")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
  });

  it("clears the dot after opening and closing with the shortcut", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    mount();
    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
    const press = () =>
      fireEvent.keyDown(document.body, {
        altKey: true,
        shiftKey: true,
        code: "KeyG",
        key: "G",
      });

    press();
    expect(screen.getByRole("region")).toBeTruthy();
    press();

    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByRole("img", { name: "New errors" })).toBeNull();
  });
});
