import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Profiler,
  type ProfilerOnRenderCallback,
  type ReactElement,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { DevConsole } from "../dev-console";
import { devtoolsEntryStore } from "../entry-store-instance";
import { CORE_TABS } from "../tabs";
import { installConsoleEnvironment, openByClick } from "./console-test-kit";

installConsoleEnvironment();

const START = Date.UTC(2026, 11, 11, 10);
const at = (second: number) => new Date(START + second * 1000).toISOString();

const entry = (
  seq: number,
  second: number,
  overrides: Partial<DevtoolsEntry>,
): DevtoolsEntry => ({
  seq,
  at: at(second),
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
  ...overrides,
});

const query = (
  seq: number,
  second: number,
  sql: string,
  { requestId = "r1", durationMs = 1 } = {},
) =>
  entry(seq, second, {
    kind: "query",
    requestId,
    durationMs,
    data: { sql, durationMs, target: null },
  });

const failedCommand = (seq: number, second: number) =>
  entry(seq, second, { data: { key: "users.ban", success: false } });

const okCommand = (seq: number, second: number) =>
  entry(seq, second, { data: { key: "users.ban", success: true } });

const append = (...entries: DevtoolsEntry[]) =>
  act(() => devtoolsEntryStore.append(entries));

const dot = () => ({
  error: screen.queryByRole("img", { name: "New errors" }) !== null,
  hint: screen.queryByRole("img", { name: "New hints" }) !== null,
});

const NO_DOT = { error: false, hint: false };
const ERROR_DOT = { error: true, hint: false };
const HINT_DOT = { error: false, hint: true };

const mount = (wrap = (console: ReactElement) => console) =>
  render(wrap(<DevConsole targetEnv="local" locale="en" />));

const lookAndClose = (container: HTMLElement, second: number) => {
  openByClick(container);
  vi.setSystemTime(new Date(at(second)));
  fireEvent.click(screen.getByRole("button", { name: "Close the console" }));
};

const spyOnErrorCount = () => {
  const commands = CORE_TABS.find((tab) => tab.id === "commands");
  if (commands?.errorCount === undefined) {
    throw new Error("the commands tab counts errors");
  }
  return vi.spyOn(
    commands as { errorCount: (entries: DevtoolsEntry[]) => number },
    "errorCount",
  );
};

const timesNormalized = (isCounted: (sql: string) => boolean) =>
  vi
    .mocked(String.prototype.replace)
    .mock.contexts.filter((text) => isCounted(String(text))).length;

beforeEach(() => {
  devtoolsEntryStore.reset("t1");
  devtoolsEntryStore.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(at(0)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("work of the closed console", () => {
  it("does not count the errors of the tabs", () => {
    const errorCount = spyOnErrorCount();
    mount();

    append(failedCommand(1, 1));
    append(failedCommand(2, 2));

    expect(errorCount).not.toHaveBeenCalled();
    expect(dot()).toEqual(ERROR_DOT);
  });

  it("counts the errors of every entry once the panel opens", () => {
    const { container } = mount();
    append(failedCommand(1, 1), failedCommand(2, 2), okCommand(3, 3));

    openByClick(container);

    expect(
      screen.getByRole("tab", { name: "Commands, 2 errors" }),
    ).toBeTruthy();
  });

  it("does not normalize sql that was seen before", () => {
    const { container } = mount();
    append(
      query(1, 1, "select 1 from seen_one"),
      query(2, 2, "select 1 from seen_two"),
    );
    lookAndClose(container, 10);
    vi.spyOn(String.prototype, "replace");

    append(query(3, 11, "select 1 from not_seen", { durationMs: 101 }));

    expect(timesNormalized((sql) => sql.includes("from seen_"))).toBe(0);
    expect(dot()).toEqual(HINT_DOT);
  });

  it("does not normalize unseen sql again when a new query arrives", () => {
    mount();
    append(
      query(1, 1, "select 1 from waiting_one"),
      query(2, 2, "select 1 from waiting_two"),
    );
    vi.spyOn(String.prototype, "replace");

    append(query(3, 3, "select 1 from newest"));

    expect(timesNormalized((sql) => sql.includes("from waiting_"))).toBe(0);
    expect(dot()).toEqual(NO_DOT);
  });
});

describe("badge of the closed console over several arrivals", () => {
  it("shows a hint when the fifth equal query arrives later than the first four", () => {
    mount();
    append(
      query(1, 1, "select 1 from users"),
      query(2, 2, "select 2 from users"),
    );
    append(
      query(3, 3, "select 3 from users"),
      query(4, 4, "select 4 from users"),
    );
    expect(dot()).toEqual(NO_DOT);

    append(query(5, 5, "select 5 from users"));

    expect(dot()).toEqual(HINT_DOT);
  });

  it("shows no hint for five equal queries of two requests", () => {
    mount();
    append(
      query(1, 1, "select 1 from users"),
      query(2, 2, "select 1 from users"),
      query(3, 3, "select 1 from users"),
      query(4, 4, "select 1 from users"),
    );

    append(query(5, 5, "select 1 from users", { requestId: "r2" }));

    expect(dot()).toEqual(NO_DOT);
  });

  it("does not add seen queries to a new one", () => {
    const { container } = mount();
    append(
      query(1, 1, "select 1 from users"),
      query(2, 2, "select 1 from users"),
      query(3, 3, "select 1 from users"),
      query(4, 4, "select 1 from users"),
    );
    lookAndClose(container, 10);

    append(query(5, 11, "select 1 from users"));

    expect(dot()).toEqual(NO_DOT);
  });

  it("does not bring back a hint that was seen", () => {
    const { container } = mount();
    append(query(1, 1, "select 1 from users", { durationMs: 101 }));
    expect(dot()).toEqual(HINT_DOT);
    lookAndClose(container, 10);

    append(okCommand(2, 11));

    expect(dot()).toEqual(NO_DOT);
  });

  it("keeps the error when a successful command follows", () => {
    mount();
    append(failedCommand(1, 1));

    append(okCommand(2, 2));

    expect(dot()).toEqual(ERROR_DOT);
  });

  it("shows no hint for a query of exactly 100 ms", () => {
    mount();

    append(query(1, 1, "select 1", { durationMs: 100 }));

    expect(dot()).toEqual(NO_DOT);
  });

  it("does not show an error from the exact moment of the last look", () => {
    const { container } = mount();
    lookAndClose(container, 10);

    append(failedCommand(1, 10));

    expect(dot()).toEqual(NO_DOT);
  });

  it("shows an unseen error that arrives after a newer entry", () => {
    const { container } = mount();
    lookAndClose(container, 10);
    append(okCommand(1, 20));

    append(failedCommand(2, 15));

    expect(dot()).toEqual(ERROR_DOT);
  });

  it("does not show an error from before the last look that arrives late", () => {
    const { container } = mount();
    lookAndClose(container, 10);
    append(okCommand(1, 20));

    append(failedCommand(2, 5));

    expect(dot()).toEqual(NO_DOT);
  });

  it.each([
    ["clear", () => devtoolsEntryStore.clear()],
    ["reset", () => devtoolsEntryStore.reset("t2")],
  ])("drops the error after %s and shows the next hint", (_action, empty) => {
    mount();
    append(failedCommand(1, 1));

    act(empty);
    expect(dot()).toEqual(NO_DOT);
    append(query(2, 2, "select 1", { durationMs: 101 }));

    expect(dot()).toEqual(HINT_DOT);
  });

  it("drops the error once 2000 newer entries push it out of the store", () => {
    mount();
    append(failedCommand(1, 1));

    append(
      ...Array.from({ length: 1999 }, (_, index) =>
        okCommand(index + 2, index + 2),
      ),
    );
    expect(dot()).toEqual(ERROR_DOT);
    append(okCommand(2001, 2001));

    expect(dot()).toEqual(NO_DOT);
  });
});

describe("a long session with the console closed", () => {
  class FakeEventSource {
    static latest: FakeEventSource | null = null;
    listeners = new Map<string, ((event: { data?: string }) => void)[]>();
    constructor() {
      FakeEventSource.latest = this;
    }
    addEventListener(
      type: string,
      listener: (event: { data?: string }) => void,
    ) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    close() {}
    emit(type: string, data: string) {
      for (const listener of this.listeners.get(type) ?? []) {
        listener({ data });
      }
    }
  }

  beforeEach(() => {
    FakeEventSource.latest = null;
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders once for 50 new stream entries on top of 2000 stored ones", async () => {
    devtoolsEntryStore.append([
      ...Array.from({ length: 1500 }, (_, index) =>
        query(index + 1, index + 1, `select 1 from stored_${index % 300}`, {
          requestId: `r${index}`,
        }),
      ),
      ...Array.from({ length: 500 }, (_, index) =>
        okCommand(index + 1501, index + 1501),
      ),
    ]);
    const onRender = vi.fn<ProfilerOnRenderCallback>();
    mount((console) => (
      <Profiler id="console" onRender={onRender}>
        {console}
      </Profiler>
    ));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => FakeEventSource.latest?.emit("open", "{}"));
    const messages = Array.from({ length: 50 }, (_, index) =>
      JSON.stringify(
        query(index + 2001, index + 2001, "select 1 from streamed", {
          requestId: `n${index}`,
        }),
      ),
    );
    const errorCount = spyOnErrorCount();
    const stringify = vi.spyOn(JSON, "stringify");
    vi.spyOn(String.prototype, "replace");
    onRender.mockClear();

    for (const message of messages) {
      act(() => FakeEventSource.latest?.emit("entry", message));
    }
    const rendersBeforeTheFrame = onRender.mock.calls.length;
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(rendersBeforeTheFrame).toBe(0);
    expect(onRender).toHaveBeenCalledTimes(1);
    expect(stringify.mock.calls.length).toBe(0);
    expect(errorCount).not.toHaveBeenCalled();
    expect(timesNormalized((sql) => sql.includes("from stored_"))).toBe(0);
    const { entries } = devtoolsEntryStore.snapshot();
    expect(entries).toHaveLength(2000);
    expect(entries[1999].seq).toBe(2050);
    expect(dot()).toEqual(NO_DOT);
  });
});
