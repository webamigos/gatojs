import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { devtoolsEntryStore } from "../entry-store-instance";
import { DevConsolePopout } from "../popout";
import en from "../messages/en.json";

vi.mock("next/navigation", () => ({ usePathname: () => "/gato-devtools" }));

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  listeners: ((event: { data: unknown }) => void)[] = [];
  constructor(public name: string) {
    FakeBroadcastChannel.instances.push(this);
  }
  addEventListener(
    _type: string,
    listener: (event: { data: unknown }) => void,
  ) {
    this.listeners.push(listener);
  }
  removeEventListener() {}
  postMessage() {}
  close() {}
}

class FakeEventSource {
  constructor(public url: string) {}
  addEventListener() {}
  close() {}
}

afterEach(() => {
  cleanup();
  removeDevtoolsSink();
  vi.unstubAllGlobals();
});

describe("pop-out before the first stream epoch", () => {
  it("ignores channel messages while the store has no epoch", () => {
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    vi.stubGlobal("EventSource", FakeEventSource);
    expect(devtoolsEntryStore.snapshot().epoch).toBeNull();
    render(
      <TestIntlProvider locale="en" messages={en}>
        <DevConsolePopout targetEnv="local" locale="en" />
      </TestIntlProvider>,
    );
    const slot = {
      seq: -1,
      at: "2026-12-11T10:00:00.000Z",
      session: null,
      requestId: null,
      page: null,
      kind: "slot",
      module: null,
      durationMs: null,
      data: {},
    };

    act(() => {
      for (const listener of FakeBroadcastChannel.instances[0]?.listeners ??
        []) {
        listener({ data: { v: 1, epoch: null, entry: slot } });
      }
    });

    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(devtoolsEntryStore.snapshot().entries).toEqual([]);
  });
});
