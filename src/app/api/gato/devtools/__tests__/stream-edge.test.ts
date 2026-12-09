// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCollector } from "@/features/devtools/services/instance";
import {
  addEntry,
  devtoolsRequest,
  parseServerEvents,
  stubDevelopment,
} from "@/features/devtools/services/__tests__/request-helpers";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { GET } from "../stream/route";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

function stubEnv(name: string, value: string | undefined) {
  vi.stubEnv(name, value);
}

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  getCollector();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(1_700_000_000_000));
  stubDevelopment(stubEnv);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

interface Opened {
  response: Response;
  reader: ReadableStreamDefaultReader<Uint8Array>;
  abort: () => void;
  text: () => string;
  isDone: () => boolean;
}

async function open(
  sessionId: string,
  options: {
    query?: string;
    lastEventId?: string;
    forwardedFor?: string;
    abortedBefore?: boolean;
  } = {},
): Promise<Opened> {
  const controller = new AbortController();
  if (options.abortedBefore) {
    controller.abort();
  }
  const response = await GET(
    devtoolsRequest(`stream${options.query ?? ""}`, {
      cookie: sessionId,
      signal: controller.signal,
      lastEventId: options.lastEventId,
      forwardedFor: options.forwardedFor,
    }),
  );
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let received = "";
  let done = false;
  const pump = async (): Promise<void> => {
    const chunk = await reader.read();
    if (chunk.done) {
      done = true;
      return;
    }
    received += decoder.decode(chunk.value, { stream: true });
    await pump();
  };
  pump().catch(() => undefined);
  return {
    response,
    reader,
    abort: () => controller.abort(),
    text: () => received,
    isDone: () => done,
  };
}

function entryIds(text: string): (string | null)[] {
  return parseServerEvents(text)
    .filter((event) => event.event === "entry")
    .map((event) => event.id);
}

function insertAt(seq: number, session: string | null, marker: string): void {
  getCollector().insert(seq, {
    session,
    requestId: null,
    page: null,
    kind: "command",
    module: null,
    durationMs: null,
    data: { marker },
  });
}

describe("closing the stream", () => {
  it("closes the body when the request aborts", async () => {
    const sessionId = getCollector().openSession();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    expect(stream.isDone()).toBe(false);

    stream.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(stream.isDone()).toBe(true);
  });

  it("closes immediately and starts no timer for an already aborted request", async () => {
    const sessionId = getCollector().openSession();

    const stream = await open(sessionId, { abortedBefore: true });
    await vi.advanceTimersByTimeAsync(10_000);

    expect(stream.response.status).toBe(200);
    expect(stream.isDone()).toBe(true);
    expect(stream.text()).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timers when the client cancels the body", async () => {
    const sessionId = getCollector().openSession();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await stream.reader.cancel();
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops sending after the client cancels the body", async () => {
    const sessionId = getCollector().openSession();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    await stream.reader.cancel();
    const atCancel = stream.text();

    addEntry(sessionId);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(stream.text()).toBe(atCancel);
  });

  it("unsubscribes exactly once when the request aborts and the body is cancelled", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const unsubscribed = vi.fn();
    const original = collector.subscribe.bind(collector);
    vi.spyOn(collector, "subscribe").mockImplementation((listener) => {
      const stop = original(listener);
      return () => {
        unsubscribed();
        stop();
      };
    });
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);

    await stream.reader.cancel();
    stream.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(unsubscribed).toHaveBeenCalledTimes(1);
  });

  it("unsubscribes exactly once when the request aborts twice", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const unsubscribed = vi.fn();
    const original = collector.subscribe.bind(collector);
    vi.spyOn(collector, "subscribe").mockImplementation((listener) => {
      const stop = original(listener);
      return () => {
        unsubscribed();
        stop();
      };
    });
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);

    stream.abort();
    stream.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(unsubscribed).toHaveBeenCalledTimes(1);
  });

  it("closes the stream when the heartbeat cannot renew the session", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    for (let index = 0; index < 8; index += 1) {
      collector.openSession();
    }
    expect(collector.hasSession(sessionId)).toBe(false);

    await vi.advanceTimersByTimeAsync(5000);
    const atClose = stream.text();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(stream.isDone()).toBe(true);
    expect(atClose).not.toContain(": heartbeat");
    expect(stream.text()).toBe(atClose);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("delivery rules", () => {
  it("sends entries inserted out of order within one batch in seq order, each once", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const first = collector.reserve();
    const second = collector.reserve();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);

    insertAt(second, sessionId, "two");
    insertAt(first, sessionId, "one");
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
    ]);
    expect(stream.text().indexOf('"marker":"one"')).toBeLessThan(
      stream.text().indexOf('"marker":"two"'),
    );
    stream.abort();
  });

  it("never resends an entry that was already sent", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const first = collector.reserve();
    const second = collector.reserve();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    insertAt(second, sessionId, "two");
    insertAt(first, sessionId, "one");
    await vi.advanceTimersByTimeAsync(100);

    insertAt(second, sessionId, "two again");
    insertAt(first, sessionId, "one again");
    await vi.advanceTimersByTimeAsync(300);

    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
    ]);
    expect(stream.text()).not.toContain("again");
    stream.abort();
  });

  it("delivers each entry once when settling stays pending across several batches", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    let release: () => void = () => undefined;
    collector.track(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );

    insertAt(collector.reserve(), sessionId, "one");
    await vi.advanceTimersByTimeAsync(100);
    insertAt(collector.reserve(), sessionId, "two");
    await vi.advanceTimersByTimeAsync(100);
    insertAt(collector.reserve(), sessionId, "three");
    await vi.advanceTimersByTimeAsync(100);
    const whilePending = entryIds(stream.text());
    release();
    await vi.advanceTimersByTimeAsync(300);

    expect(whilePending).toEqual([]);
    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
      `${collector.epoch}:3`,
    ]);
    stream.abort();
  });

  it("does not resend a replayed entry that arrives again live", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(sessionId);
    addEntry(sessionId);
    addEntry(sessionId);
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);

    insertAt(3, sessionId, "duplicate");
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
      `${collector.epoch}:3`,
    ]);
    stream.abort();
  });

  it("never streams an unattributed entry live without a loopback peer", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);

    addEntry(null, { marker: "unattributed" });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([]);
    expect(stream.text()).not.toContain("unattributed");
    stream.abort();
  });

  it("streams a live unattributed entry to a loopback peer", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const stream = await open(sessionId, { forwardedFor: "127.0.0.1" });
    await vi.advanceTimersByTimeAsync(100);

    addEntry(null, { marker: "unattributed" });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([`${collector.epoch}:1`]);
    stream.abort();
  });

  it("never streams another session's live entry, even to a loopback peer", async () => {
    const collector = getCollector();
    const sessionA = collector.openSession();
    const sessionB = collector.openSession();
    const stream = await open(sessionA, { forwardedFor: "127.0.0.1" });
    await vi.advanceTimersByTimeAsync(100);

    addEntry(sessionB, { marker: "belongs to b" });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([]);
    expect(stream.text()).not.toContain("belongs to b");
    stream.abort();
  });
});

describe("Last-Event-ID parsing", () => {
  it("accepts a two digit seq of the current epoch", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    for (let index = 0; index < 15; index += 1) {
      addEntry(sessionId);
    }

    const stream = await open(sessionId, {
      lastEventId: `${collector.epoch}:12`,
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:13`,
      `${collector.epoch}:14`,
      `${collector.epoch}:15`,
    ]);
    expect(stream.text()).not.toContain("event: reset");
    stream.abort();
  });

  it.each([
    (epoch: string) => `${epoch}:7x`,
    (epoch: string) => `x${epoch}:2`,
    (epoch: string) => `${epoch}x:2`,
    (epoch: string) => `${epoch}:-3`,
    (epoch: string) => `${epoch}:2:3`,
  ])("resets for a malformed id", async (build) => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(sessionId);
    addEntry(sessionId);
    addEntry(sessionId);

    const stream = await open(sessionId, {
      lastEventId: build(collector.epoch),
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(stream.text()).toContain("event: reset");
    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
      `${collector.epoch}:3`,
    ]);
    stream.abort();
  });

  it("ignores a since that is not an integer", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(sessionId);
    addEntry(sessionId);

    const stream = await open(sessionId, { query: "?since=abc" });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
    ]);
    stream.abort();
  });

  it("treats a negative since as 0", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(sessionId);

    const stream = await open(sessionId, { query: "?since=-4" });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(stream.text())).toEqual([`${collector.epoch}:1`]);
    stream.abort();
  });
});

describe("event framing", () => {
  it("gives hello and reset no id line and entries an id line", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(sessionId);

    const stream = await open(sessionId, { lastEventId: "old:1" });
    await vi.advanceTimersByTimeAsync(100);

    const events = parseServerEvents(stream.text());
    const hello = events.find((event) => event.event === "hello");
    const reset = events.find((event) => event.event === "reset");
    const entry = events.find((event) => event.event === "entry");
    expect(hello?.id).toBeNull();
    expect(reset?.id).toBeNull();
    expect(entry?.id).toBe(`${collector.epoch}:1`);
    expect(stream.text()).toContain(
      `event: hello\ndata: {"epoch":"${collector.epoch}","lastSeq":1}\n\n`,
    );
    expect(stream.text()).toContain(
      `event: reset\ndata: {"epoch":"${collector.epoch}"}\n\n`,
    );
    expect(stream.text().startsWith("retry: 1000\n\n")).toBe(true);
    stream.abort();
  });

  it("sends the heartbeat as a bare comment line", async () => {
    const sessionId = getCollector().openSession();
    const stream = await open(sessionId);

    await vi.advanceTimersByTimeAsync(5000);

    expect(stream.text().endsWith(": heartbeat\n\n")).toBe(true);
    stream.abort();
  });
});

describe("writes after close", () => {
  it("writes nothing for a late collector entry after the request aborts", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    let lateListener: ((entry: DevtoolsEntry) => void) | null = null;
    const original = collector.subscribe.bind(collector);
    vi.spyOn(collector, "subscribe").mockImplementation((listener) => {
      lateListener = listener;
      const stop = original(listener);
      return () => {
        stop();
      };
    });
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    stream.abort();
    await vi.advanceTimersByTimeAsync(0);
    const atClose = stream.text();

    expect(lateListener).not.toBeNull();
    (lateListener as unknown as (entry: DevtoolsEntry) => void)({
      seq: 99,
      at: "2023-11-14T22:13:20.000Z",
      session: sessionId,
      requestId: null,
      page: null,
      kind: "command",
      module: null,
      durationMs: null,
      data: { marker: "late" },
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(stream.text()).toBe(atClose);
    expect(stream.text()).not.toContain("late");
    expect(stream.isDone()).toBe(true);
  });

  it("writes nothing for a heartbeat that fires after the request aborts", async () => {
    const sessionId = getCollector().openSession();
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    vi.spyOn(globalThis, "clearInterval").mockImplementation(() => undefined);
    stream.abort();
    await vi.advanceTimersByTimeAsync(0);
    const atClose = stream.text();

    await vi.advanceTimersByTimeAsync(10_000);

    expect(stream.text()).toBe(atClose);
    expect(stream.text()).not.toContain(": heartbeat");
  });

  it("writes nothing for a late collector entry after the body is cancelled", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    let lateListener: ((entry: DevtoolsEntry) => void) | null = null;
    const original = collector.subscribe.bind(collector);
    vi.spyOn(collector, "subscribe").mockImplementation((listener) => {
      lateListener = listener;
      return original(listener);
    });
    const stream = await open(sessionId);
    await vi.advanceTimersByTimeAsync(100);
    await stream.reader.cancel();
    const atCancel = stream.text();

    (lateListener as unknown as (entry: DevtoolsEntry) => void)({
      seq: 99,
      at: "2023-11-14T22:13:20.000Z",
      session: sessionId,
      requestId: null,
      page: null,
      kind: "command",
      module: null,
      durationMs: null,
      data: { marker: "late" },
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(stream.text()).toBe(atCancel);
  });
});

describe("Last-Event-ID prefix", () => {
  it.each([
    (epoch: string) => `junk:${epoch}:3`,
    (epoch: string) => `:${epoch}:3`,
    (epoch: string) => `1:${epoch}:3`,
    (epoch: string) => `x${epoch}:3`,
  ])("resets when a prefix precedes a valid epoch and seq", async (build) => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    for (let index = 0; index < 5; index += 1) {
      addEntry(sessionId);
    }

    const stream = await open(sessionId, {
      lastEventId: build(collector.epoch),
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(stream.text()).toContain("event: reset");
    expect(entryIds(stream.text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
      `${collector.epoch}:3`,
      `${collector.epoch}:4`,
      `${collector.epoch}:5`,
    ]);
    stream.abort();
  });
});
