import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { createEntryStore } from "../../contracts/entry-store";
import { connectDevtoolsStream } from "../stream-client";

const entry = (seq: number, kind = "command"): DevtoolsEntry => ({
  seq,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: null,
  kind,
  module: null,
  durationMs: null,
  data: {},
});

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readyState = 0;
  closed = false;
  listeners = new Map<string, ((event: unknown) => void)[]>();
  onopen: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessage: ((event: unknown) => void) | null = null;

  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  removeEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((item) => item !== listener),
    );
  }

  close() {
    this.closed = true;
    this.readyState = 2;
  }

  emit(type: string, data?: unknown, lastEventId = "") {
    const event = {
      type,
      data: typeof data === "string" ? data : JSON.stringify(data),
      lastEventId,
    };
    if (type === "error") {
      this.readyState = 2;
    }
    if (type === "open") {
      this.readyState = 1;
    }
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
    const property = this[`on${type}` as "onopen" | "onerror" | "onmessage"];
    property?.(event);
  }
}

type PollReply = { status: number; body?: unknown } | "network-error";

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const setup = (options: { polls?: PollReply[]; maxEntries?: number } = {}) => {
  const requests: { url: string; method: string }[] = [];
  const polls = [...(options.polls ?? [])];
  const fetchFake = vi.fn(async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    requests.push({ url, method });
    if (method === "POST") {
      return respond(200, { epoch: "e1" });
    }
    const next = polls.shift() ?? {
      status: 200,
      body: { epoch: "e1", entries: [], lastSeq: 0 },
    };
    if (next === "network-error") {
      throw new TypeError("network down");
    }
    return respond(next.status, next.body ?? {});
  });
  const store = createEntryStore({ maxEntries: options.maxEntries ?? 100 });
  const onStatus = vi.fn();
  const connection = connectDevtoolsStream({
    fetch: fetchFake,
    EventSource: FakeEventSource,
    store,
    onStatus,
  } as unknown as Parameters<typeof connectDevtoolsStream>[0]);
  const posts = () => requests.filter((item) => item.method === "POST");
  const gets = () => requests.filter((item) => item.method === "GET");
  const source = (index = 0) => FakeEventSource.instances[index];
  return { store, connection, requests, posts, gets, source, onStatus };
};

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("devtools stream client", () => {
  it("posts the session first and then opens the stream with since=0", async () => {
    const { posts, requests, source } = setup();

    expect(FakeEventSource.instances).toHaveLength(0);
    await flush();

    expect(posts()).toEqual([
      { url: "/api/gato/devtools/session", method: "POST" },
    ]);
    expect(requests).toHaveLength(1);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(source().url).toBe("/api/gato/devtools/stream?since=0");
  });

  it("resumes the stream from the store's lastSeq", async () => {
    const store = createEntryStore({ maxEntries: 100 });
    store.append([entry(1), entry(2), entry(3), entry(4)]);
    connectDevtoolsStream({
      fetch: async () => respond(200, { epoch: "e1" }),
      EventSource: FakeEventSource,
      store,
      onStatus: () => undefined,
    } as unknown as Parameters<typeof connectDevtoolsStream>[0]);

    await flush();

    expect(FakeEventSource.instances[0].url).toBe(
      "/api/gato/devtools/stream?since=4",
    );
  });

  it("sets the epoch from hello and appends entry events", async () => {
    const { store, source } = setup();
    await flush();

    source().emit("hello", { epoch: "e1", lastSeq: 0 });
    source().emit("entry", entry(1), "e1:1");
    source().emit("entry", entry(2, "event"), "e1:2");
    await vi.advanceTimersByTimeAsync(100);

    const snapshot = store.snapshot();
    expect(snapshot.epoch).toBe("e1");
    expect(snapshot.entries.map((item) => item.seq)).toEqual([1, 2]);
    expect(snapshot.lastSeq).toBe(2);
    expect(snapshot.counts).toEqual({ command: 1, event: 1 });
  });

  it("clears the store and takes the new epoch on a reset event", async () => {
    const { store, source } = setup();
    await flush();
    source().emit("hello", { epoch: "e1", lastSeq: 0 });
    source().emit("entry", entry(1), "e1:1");
    source().emit("entry", entry(2), "e1:2");

    source().emit("reset", { epoch: "e2" });

    expect(store.snapshot()).toEqual({
      epoch: "e2",
      entries: [],
      lastSeq: 0,
      counts: {},
    });
    source().emit("entry", entry(1), "e2:1");
    source().emit("entry", entry(2), "e2:2");
    await vi.advanceTimersByTimeAsync(100);
    expect(store.snapshot().entries.map((item) => item.seq)).toEqual([1, 2]);
    expect(store.snapshot().epoch).toBe("e2");
    expect(store.snapshot().lastSeq).toBe(2);
  });

  it("ignores an entry event whose data is not valid json", async () => {
    const { store, source } = setup();
    await flush();
    source().emit("entry", entry(1), "e1:1");

    expect(() => source().emit("entry", "{not json", "e1:2")).not.toThrow();
    await vi.advanceTimersByTimeAsync(100);

    expect(store.snapshot().entries.map((item) => item.seq)).toEqual([1]);
  });

  it("does not poll while the stream is healthy", async () => {
    const { gets } = setup();
    await flush();

    await vi.advanceTimersByTimeAsync(60000);

    expect(gets()).toEqual([]);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("polls entries since lastSeq every 2 seconds after the stream errors", async () => {
    const { store, source, gets } = setup({
      polls: [
        {
          status: 200,
          body: { epoch: "e1", entries: [entry(3), entry(4)], lastSeq: 4 },
        },
        {
          status: 200,
          body: { epoch: "e1", entries: [entry(5)], lastSeq: 5 },
        },
      ],
    });
    await flush();
    source().emit("entry", entry(1), "e1:1");
    source().emit("entry", entry(2), "e1:2");

    source().emit("error");
    await vi.advanceTimersByTimeAsync(1999);
    expect(gets()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(gets()).toEqual([
      { url: "/api/gato/devtools/entries?since=2", method: "GET" },
    ]);
    expect(store.snapshot().entries.map((item) => item.seq)).toEqual([
      1, 2, 3, 4,
    ]);

    await vi.advanceTimersByTimeAsync(2000);
    expect(gets().map((item) => item.url)).toEqual([
      "/api/gato/devtools/entries?since=2",
      "/api/gato/devtools/entries?since=4",
    ]);
    expect(store.snapshot().lastSeq).toBe(5);
  });

  it("polls since the server cursor, not the browser records", async () => {
    const { store, source, gets } = setup({
      polls: [
        { status: 200, body: { epoch: "e1", entries: [entry(3)], lastSeq: 3 } },
      ],
    });
    await flush();
    source().emit("entry", entry(1), "e1:1");
    source().emit("entry", entry(2), "e1:2");
    store.append([entry(-1), entry(-2)]);

    source().emit("error");
    await vi.advanceTimersByTimeAsync(2000);

    expect(gets()[0].url).toBe("/api/gato/devtools/entries?since=2");
    expect(store.snapshot().lastSeq).toBe(3);
  });

  it("retries the stream every 10 seconds with the current lastSeq", async () => {
    const { source, gets } = setup({
      polls: [
        { status: 200, body: { epoch: "e1", entries: [entry(3)], lastSeq: 3 } },
      ],
    });
    await flush();
    source().emit("entry", entry(1), "e1:1");
    source().emit("entry", entry(2), "e1:2");

    source().emit("error");
    await vi.advanceTimersByTimeAsync(9999);
    expect(FakeEventSource.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(source(1).url).toBe("/api/gato/devtools/stream?since=3");
    expect(gets().length).toBeGreaterThan(0);

    source(1).emit("open");
    source(1).emit("hello", { epoch: "e1", lastSeq: 3 });
    const pollsBefore = gets().length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(gets()).toHaveLength(pollsBefore);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("keeps retrying every 10 seconds while the stream keeps failing", async () => {
    const { source } = setup();
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(10000);
    source(1).emit("error");

    await vi.advanceTimersByTimeAsync(10000);

    expect(FakeEventSource.instances).toHaveLength(3);
  });

  it("posts the session once again when a poll answers 401", async () => {
    const { store, source, posts, gets } = setup({
      polls: [
        { status: 401 },
        { status: 200, body: { epoch: "e1", entries: [entry(1)], lastSeq: 1 } },
      ],
    });
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);
    expect(posts()).toHaveLength(2);
    expect(store.snapshot().entries).toEqual([]);

    await vi.advanceTimersByTimeAsync(2000);
    expect(posts()).toHaveLength(2);
    expect(gets()).toHaveLength(2);
    expect(store.snapshot().entries.map((item) => item.seq)).toEqual([1]);
  });

  it("does not post the session again for a 500 from polling", async () => {
    const { posts, source } = setup({
      polls: [{ status: 500 }, { status: 500 }],
    });
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(4000);

    expect(posts()).toHaveLength(1);
  });

  it("keeps polling after a network failure", async () => {
    const { store, source, gets } = setup({
      polls: [
        "network-error",
        { status: 200, body: { epoch: "e1", entries: [entry(1)], lastSeq: 1 } },
      ],
    });
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(4000);

    expect(gets()).toHaveLength(2);
    expect(store.snapshot().entries.map((item) => item.seq)).toEqual([1]);
  });

  it("closes the source and clears every timer on close while streaming", async () => {
    const { connection, source, requests } = setup();
    await flush();

    connection.close();

    expect(source().closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60000);
    expect(requests).toHaveLength(1);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("clears the poll and retry timers on close while polling", async () => {
    const { connection, source, gets } = setup();
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(2000);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    const pollsBefore = gets().length;

    connection.close();

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60000);
    expect(gets()).toHaveLength(pollsBefore);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("closes a retried source on close", async () => {
    const { connection, source } = setup();
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(10000);

    connection.close();

    expect(source(1).closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("opens no stream when closed before the session post settles", async () => {
    const { connection } = setup();

    connection.close();
    await vi.advanceTimersByTimeAsync(60000);

    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it("only talks to its own origin under /api/gato/devtools", async () => {
    const { source, requests } = setup({
      polls: [{ status: 401 }, { status: 200, body: { entries: [] } }],
    });
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(10000);

    const urls = [
      ...requests.map((item) => item.url),
      ...FakeEventSource.instances.map((item) => item.url),
    ];
    expect(urls.length).toBeGreaterThan(3);
    for (const url of urls) {
      expect(url.startsWith("/api/gato/devtools/")).toBe(true);
    }
  });
});
