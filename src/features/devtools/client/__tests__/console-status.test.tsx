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

const failedCommand = (seq: number) =>
  entry({ seq, kind: "command", data: { key: "a.b", success: false } });
const slowQuery = (seq: number) =>
  entry({
    seq,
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
  stubMatchMedia(false);
  vi.useFakeTimers();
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

    append(failedCommand(2));

    expect(screen.getByRole("img", { name: "New errors" })).toBeTruthy();
  });

  it("downgrades to the hint dot when only an old error was seen", () => {
    devtoolsEntryStore.append([failedCommand(1)]);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    append(slowQuery(2));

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
