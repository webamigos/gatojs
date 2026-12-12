import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEntryStore } from "../../contracts/entry-store";
import { connectDevtoolsStream } from "../stream-client";

class SilentEventSource {
  static instances: SilentEventSource[] = [];

  constructor(public url: string) {
    SilentEventSource.instances.push(this);
  }

  addEventListener() {}

  close() {}
}

function buildDeps(fetchFake: unknown) {
  return {
    fetch: fetchFake,
    EventSource: SilentEventSource,
    store: createEntryStore({ maxEntries: 100 }),
    onStatus: () => undefined,
  } as unknown as Parameters<typeof connectDevtoolsStream>[0];
}

describe("devtools stream client session opening", () => {
  beforeEach(() => {
    SilentEventSource.instances = [];
  });

  it("sends one session request when two connections start before the first reply", async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetchFake = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    const deps = {
      fetch: fetchFake,
      EventSource: SilentEventSource,
      store: createEntryStore({ maxEntries: 100 }),
      onStatus: () => undefined,
    } as unknown as Parameters<typeof connectDevtoolsStream>[0];

    const first = connectDevtoolsStream(deps);
    first.close();
    const second = connectDevtoolsStream(deps);

    answer(new Response(JSON.stringify({ epoch: "e1" }), { status: 200 }));
    await vi.waitFor(() => {
      expect(SilentEventSource.instances).toHaveLength(1);
    });

    expect(fetchFake).toHaveBeenCalledTimes(1);
    second.close();
  });

  it("sends a new session request after the first shared request rejected", async () => {
    const fetchFake = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValue(
        new Response(JSON.stringify({ epoch: "e1" }), { status: 200 }),
      );
    const deps = buildDeps(fetchFake);

    const first = connectDevtoolsStream(deps);
    await vi.waitFor(() => {
      expect(fetchFake).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    first.close();

    const second = connectDevtoolsStream(deps);
    await vi.waitFor(() => {
      expect(SilentEventSource.instances).toHaveLength(1);
    });

    expect(fetchFake).toHaveBeenCalledTimes(2);
    expect(fetchFake).toHaveBeenLastCalledWith("/api/gato/devtools/session", {
      method: "POST",
    });
    second.close();
  });

  it("opens a stream for the connection that stays when the other one closed during the pending request", async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetchFake = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    const deps = buildDeps(fetchFake);

    const closing = connectDevtoolsStream(deps);
    const staying = connectDevtoolsStream(deps);
    closing.close();

    answer(new Response(JSON.stringify({ epoch: "e1" }), { status: 200 }));
    await vi.waitFor(() => {
      expect(SilentEventSource.instances).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(SilentEventSource.instances).toHaveLength(1);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    staying.close();
  });

  it("opens both streams only after the single session POST and with the stream url", async () => {
    const log: string[] = [];
    const fetchFake = vi.fn(async (url: string, init?: { method?: string }) => {
      log.push(`fetch ${init?.method ?? "GET"} ${url}`);
      return new Response(JSON.stringify({ epoch: "e1" }), { status: 200 });
    });
    class LoggingEventSource extends SilentEventSource {
      constructor(url: string) {
        super(url);
        log.push(`stream ${url}`);
      }
    }
    const deps = {
      ...buildDeps(fetchFake),
      EventSource: LoggingEventSource,
    };

    const first = connectDevtoolsStream(deps);
    const second = connectDevtoolsStream(deps);
    await vi.waitFor(() => {
      expect(SilentEventSource.instances).toHaveLength(2);
    });

    expect(log).toEqual([
      "fetch POST /api/gato/devtools/session",
      "stream /api/gato/devtools/stream?since=0",
      "stream /api/gato/devtools/stream?since=0",
    ]);
    first.close();
    second.close();
  });
});
