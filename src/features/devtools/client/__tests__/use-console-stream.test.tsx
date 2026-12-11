import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVTOOLS_SINK_KEY } from "@/shared/lib/devtools/probe";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { useDevtoolsStream, useWindowSink } from "../use-console-stream";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, ((event: { data?: string }) => void)[]>();
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: { data?: string }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown = {}) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: JSON.stringify(data) });
    }
  }
}

function StatusProbe({ tick = 0 }: { tick?: number }) {
  return <p data-tick={tick}>{useDevtoolsStream()}</p>;
}

function SinkProbe({ tick = 0 }: { tick?: number }) {
  useWindowSink();
  return <p>{tick}</p>;
}

const sinkOf = () => (globalThis as Record<symbol, unknown>)[DEVTOOLS_SINK_KEY];

beforeEach(() => {
  vi.useFakeTimers();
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
  removeDevtoolsSink();
  Reflect.deleteProperty(window, "EventSource");
  vi.useRealTimers();
});

describe("useDevtoolsStream", () => {
  it("re-renders the consumer when the stream status changes", async () => {
    render(<StatusProbe />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("connecting")).toBeTruthy();

    act(() => FakeEventSource.instances[0].emit("open"));
    expect(screen.getByText("live")).toBeTruthy();

    act(() => FakeEventSource.instances[0].emit("error"));
    expect(screen.getByText("polling")).toBeTruthy();
  });

  it("opens one stream and keeps it across re-renders", async () => {
    const { rerender } = render(<StatusProbe tick={0} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    rerender(<StatusProbe tick={1} />);
    rerender(<StatusProbe tick={2} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0].closed).toBe(false);
  });

  it("closes the stream on unmount", async () => {
    const { unmount } = render(<StatusProbe />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    unmount();

    expect(FakeEventSource.instances[0].closed).toBe(true);
  });

  it("stays connecting without EventSource support", () => {
    Reflect.deleteProperty(window, "EventSource");

    render(<StatusProbe />);

    expect(screen.getByText("connecting")).toBeTruthy();
  });
});

describe("useWindowSink", () => {
  it("installs the sink once and keeps it across re-renders", () => {
    const { rerender } = render(<SinkProbe tick={0} />);
    const installed = sinkOf();
    expect(installed).toBeDefined();

    rerender(<SinkProbe tick={1} />);
    rerender(<SinkProbe tick={2} />);

    expect(sinkOf()).toBe(installed);
  });

  it("removes the sink on unmount", () => {
    const { unmount } = render(<SinkProbe />);

    unmount();

    expect(sinkOf()).toBeUndefined();
  });
});
