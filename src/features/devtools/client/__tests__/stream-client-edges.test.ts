import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { createEntryStore } from "../../contracts/entry-store";
import { connectDevtoolsStream } from "../stream-client";

const entry = (seq: number): DevtoolsEntry => ({
  seq,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
});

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

  emit(type: string, data?: unknown) {
    const text =
      typeof data === "string" || data === undefined
        ? data
        : JSON.stringify(data);
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: text });
    }
  }
}

type Handler = (url: string, method: string) => Promise<unknown> | unknown;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

const defaultHandler: Handler = (_url, method) =>
  method === "POST"
    ? json(200, { epoch: "e1" })
    : json(200, { epoch: "e1", entries: [], lastSeq: 0 });

const setup = (
  handler: Handler = defaultHandler,
  store = createEntryStore({ maxEntries: 100 }),
) => {
  const requests: { url: string; method: string }[] = [];
  const onStatus = vi.fn();
  const fetchFake = vi.fn(async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    requests.push({ url, method });
    return handler(url, method);
  });
  const connection = connectDevtoolsStream({
    fetch: fetchFake,
    EventSource: FakeEventSource,
    store,
    onStatus,
  } as unknown as Parameters<typeof connectDevtoolsStream>[0]);
  return {
    store,
    connection,
    onStatus,
    requests,
    statuses: () => onStatus.mock.calls.map(([status]) => status as string),
    gets: () => requests.filter((item) => item.method === "GET"),
    posts: () => requests.filter((item) => item.method === "POST"),
    source: (index = 0) => FakeEventSource.instances[index],
  };
};

const flush = () => vi.advanceTimersByTimeAsync(0);
const seqsOf = (store: ReturnType<typeof createEntryStore>) =>
  store.snapshot().entries.map((item) => item.seq);

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("stream client statuses", () => {
  it("reports connecting, live and polling in order", async () => {
    const { statuses, source } = setup();
    expect(statuses()).toEqual(["connecting"]);

    await flush();
    source().emit("open");
    expect(statuses()).toEqual(["connecting", "live"]);

    source().emit("error");
    expect(statuses()).toEqual(["connecting", "live", "polling"]);
  });

  it("reports live again and stops all timers when a retried stream opens", async () => {
    const { statuses, source } = setup();
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(10000);

    source(1).emit("open");

    expect(statuses().at(-1)).toBe("live");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports polling after a successful poll", async () => {
    const { statuses, source } = setup();
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(statuses()).toEqual(["connecting", "polling", "polling"]);
  });

  it("reports unreachable for a non-ok poll without appending its body", async () => {
    const { statuses, store, source } = setup((_url, method) =>
      method === "POST"
        ? json(200, { epoch: "e1" })
        : json(500, { epoch: "e1", entries: [entry(1)], lastSeq: 1 }),
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(statuses()).toEqual(["connecting", "polling", "unreachable"]);
    expect(seqsOf(store)).toEqual([]);
  });

  it("reports unreachable when the poll request fails", async () => {
    const { statuses, source } = setup((_url, method) => {
      if (method === "POST") {
        return json(200, { epoch: "e1" });
      }
      throw new TypeError("network down");
    });
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(statuses()).toEqual(["connecting", "polling", "unreachable"]);
  });

  it("reports unreachable when the poll body is not json", async () => {
    const { statuses, source } = setup((_url, method) =>
      method === "POST"
        ? json(200, { epoch: "e1" })
        : new Response("<html>", { status: 200 }),
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(statuses()).toEqual(["connecting", "polling", "unreachable"]);
  });
});

describe("stream client session failures", () => {
  it("falls back to polling without a stream when the session post fails", async () => {
    const { statuses, gets, source } = setup((_url, method) => {
      if (method === "POST") {
        throw new TypeError("network down");
      }
      return json(200, { epoch: "e1", entries: [entry(1)], lastSeq: 1 });
    });

    await flush();

    expect(statuses()).toEqual(["connecting", "unreachable", "polling"]);
    expect(FakeEventSource.instances).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(gets()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(8000);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(source().url).toBe("/api/gato/devtools/stream?since=1");
  });

  it("falls back to polling when the session post answers non-ok", async () => {
    const { statuses } = setup((_url, method) =>
      method === "POST" ? json(500, {}) : defaultHandler(_url, method),
    );

    await flush();

    expect(statuses()).toEqual(["connecting", "polling"]);
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it("clears every timer on close after a failed session post", async () => {
    const { connection } = setup((_url, method) => {
      if (method === "POST") {
        throw new TypeError("network down");
      }
      return defaultHandler(_url, method);
    });
    await flush();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    connection.close();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("stream client epochs", () => {
  it("adopts the epoch from hello without clearing the entries", async () => {
    const store = createEntryStore({ maxEntries: 100 });
    store.append([entry(1)]);
    const { source } = setup(defaultHandler, store);
    await flush();

    source().emit("hello", { epoch: "e1", lastSeq: 1 });

    expect(store.snapshot().epoch).toBe("e1");
    expect(seqsOf(store)).toEqual([1]);
  });

  it("keeps the store on a hello with the same epoch", async () => {
    const store = createEntryStore({ maxEntries: 100 });
    store.append([entry(1)]);
    const { source } = setup(defaultHandler, store);
    await flush();
    source().emit("hello", { epoch: "e1", lastSeq: 1 });

    source().emit("hello", { epoch: "e1", lastSeq: 1 });

    expect(seqsOf(store)).toEqual([1]);
    expect(store.snapshot().lastSeq).toBe(1);
  });

  it("resets the store on a hello with a different epoch", async () => {
    const store = createEntryStore({ maxEntries: 100 });
    const { source } = setup(defaultHandler, store);
    await flush();
    source().emit("hello", { epoch: "e1", lastSeq: 0 });
    source().emit("entry", entry(1));

    source().emit("hello", { epoch: "e2", lastSeq: 0 });

    expect(store.snapshot()).toEqual({
      epoch: "e2",
      entries: [],
      lastSeq: 0,
      counts: {},
    });
  });

  it.each([{ epoch: 5 }, { epoch: null }, {}])(
    "ignores a hello whose epoch is %j",
    async (payload) => {
      const store = createEntryStore({ maxEntries: 100 });
      const { source } = setup(defaultHandler, store);
      await flush();

      source().emit("hello", payload);

      expect(store.snapshot().epoch).toBeNull();
    },
  );

  it.each(["null", "5", '"text"', "not json", undefined])(
    "survives a hello or reset with payload %s",
    async (payload) => {
      const store = createEntryStore({ maxEntries: 100 });
      store.append([entry(1)]);
      const { source } = setup(defaultHandler, store);
      await flush();

      expect(() => source().emit("hello", payload)).not.toThrow();
      expect(() => source().emit("reset", payload)).not.toThrow();

      expect(seqsOf(store)).toEqual([1]);
      expect(store.snapshot().epoch).toBeNull();
    },
  );

  it.each([{ epoch: 5 }, { epoch: null }, {}])(
    "ignores a reset whose epoch is %j",
    async (payload) => {
      const store = createEntryStore({ maxEntries: 100 });
      store.append([entry(1)]);
      const { source } = setup(defaultHandler, store);
      await flush();

      source().emit("reset", payload);

      expect(seqsOf(store)).toEqual([1]);
    },
  );

  it("adopts the epoch of the first poll and appends its entries", async () => {
    const { store, source } = setup((_url, method) =>
      method === "POST"
        ? json(200, { epoch: "e1" })
        : json(200, { epoch: "e1", entries: [entry(1)], lastSeq: 1 }),
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(store.snapshot().epoch).toBe("e1");
    expect(seqsOf(store)).toEqual([1]);
  });

  it("appends the entries of a poll whose epoch is missing or not a string", async () => {
    const replies = [
      { entries: [entry(1)] },
      { epoch: 7, entries: [entry(2)] },
    ];
    const { store, source } = setup((_url, method) =>
      method === "POST" ? json(200, {}) : json(200, replies.shift()),
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(4000);

    expect(seqsOf(store)).toEqual([1, 2]);
    expect(store.snapshot().epoch).toBeNull();
  });

  it("resets on a poll with a new epoch and asks again from 0", async () => {
    const store = createEntryStore({ maxEntries: 100 });
    store.reset("e1");
    store.append([entry(1), entry(2)]);
    const replies = [
      { epoch: "e2", entries: [entry(1)], lastSeq: 1 },
      { epoch: "e2", entries: [entry(1)], lastSeq: 1 },
    ];
    const { source, gets } = setup(
      (_url, method) =>
        method === "POST" ? json(200, {}) : json(200, replies.shift()),
      store,
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);
    expect(store.snapshot()).toEqual({
      epoch: "e2",
      entries: [],
      lastSeq: 0,
      counts: {},
    });

    await vi.advanceTimersByTimeAsync(2000);
    expect(gets().map((item) => item.url)).toEqual([
      "/api/gato/devtools/entries?since=2",
      "/api/gato/devtools/entries?since=0",
    ]);
    expect(seqsOf(store)).toEqual([1]);
  });

  it.each([
    { epoch: "e1", entries: "oops" },
    { epoch: "e1", entries: null },
    { epoch: "e1" },
  ])("does not append entries that are not an array: %j", async (body) => {
    const { store, statuses, source } = setup((_url, method) =>
      method === "POST" ? json(200, {}) : json(200, body),
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(seqsOf(store)).toEqual([]);
    expect(statuses().at(-1)).toBe("polling");
  });
});

describe("stream client malformed entries", () => {
  it.each([
    "5",
    '"text"',
    "null",
    "[]",
    "{}",
    '{"seq":"1"}',
    '{"seq":null}',
    "not json",
    undefined,
  ])("ignores an entry event with payload %s", async (payload) => {
    const { store, source } = setup();
    await flush();

    expect(() => source().emit("entry", payload)).not.toThrow();

    expect(seqsOf(store)).toEqual([]);
    expect(store.snapshot().lastSeq).toBe(0);
  });
});

describe("stream client polling guards", () => {
  it("does not start a second poll while one is in flight", async () => {
    let release: (value: Response) => void = () => undefined;
    const { gets, source } = setup((_url, method) =>
      method === "POST"
        ? json(200, {})
        : new Promise<Response>((resolve) => {
            release = resolve;
          }),
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(8000);
    expect(gets()).toHaveLength(1);

    release(json(200, { epoch: "e1", entries: [], lastSeq: 0 }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(gets()).toHaveLength(2);
  });

  it("ignores a poll response that arrives after close", async () => {
    let release: (value: Response) => void = () => undefined;
    const { connection, store, statuses, source } = setup((_url, method) =>
      method === "POST"
        ? json(200, {})
        : new Promise<Response>((resolve) => {
            release = resolve;
          }),
    );
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(2000);
    const before = statuses();

    connection.close();
    release(json(200, { epoch: "e1", entries: [entry(1)], lastSeq: 1 }));
    await flush();

    expect(seqsOf(store)).toEqual([]);
    expect(statuses()).toEqual(before);
  });

  it("ignores a poll body that finishes parsing after close", async () => {
    let finishBody: (value: unknown) => void = () => undefined;
    const slowBody = {
      ok: true,
      status: 200,
      json: () =>
        new Promise((resolve) => {
          finishBody = resolve;
        }),
    };
    const { connection, store, statuses, source } = setup((_url, method) =>
      method === "POST" ? json(200, {}) : slowBody,
    );
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(2000);
    const before = statuses();

    connection.close();
    finishBody({ epoch: "e1", entries: [entry(1)], lastSeq: 1 });
    await flush();

    expect(seqsOf(store)).toEqual([]);
    expect(statuses()).toEqual(before);
  });
});

describe("stream client answers after close", () => {
  it.each([401, 500])(
    "does nothing for a late %i poll answer",
    async (status) => {
      let release: (value: Response) => void = () => undefined;
      const { connection, posts, statuses, source } = setup((_url, method) =>
        method === "POST"
          ? json(200, {})
          : new Promise<Response>((resolve) => {
              release = resolve;
            }),
      );
      await flush();
      source().emit("error");
      await vi.advanceTimersByTimeAsync(2000);
      const before = statuses();

      connection.close();
      release(json(status, {}));
      await flush();

      expect(posts()).toHaveLength(1);
      expect(statuses()).toEqual(before);
    },
  );
});

describe("stream client fallback timers", () => {
  it("closes the failed source when it falls back", async () => {
    const { source } = setup();
    await flush();

    source().emit("error");

    expect(source().closed).toBe(true);
  });

  it("keeps a single retry timer when the stream errors twice", async () => {
    const { source } = setup();
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(5000);
    source().emit("error");

    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeEventSource.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("keeps a single poll interval when the stream errors twice", async () => {
    const { source, gets } = setup();
    await flush();
    source().emit("error");
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(gets()).toHaveLength(1);
  });

  it("closes the stream and clears every timer on close in each state", async () => {
    const streaming = setup();
    await flush();
    streaming.connection.close();
    expect(streaming.source().closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    FakeEventSource.instances = [];
    const polling = setup();
    await flush();
    polling.source().emit("error");
    polling.connection.close();
    expect(vi.getTimerCount()).toBe(0);

    FakeEventSource.instances = [];
    const retried = setup();
    await flush();
    retried.source().emit("error");
    await vi.advanceTimersByTimeAsync(10000);
    retried.source(1).emit("open");
    retried.connection.close();
    expect(retried.source(1).closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("stream client overlap and reset", () => {
  it("does not duplicate entries delivered by both a poll and the stream", async () => {
    let release: (value: Response) => void = () => undefined;
    const { store, source } = setup((_url, method) =>
      method === "POST"
        ? json(200, {})
        : new Promise<Response>((resolve) => {
            release = resolve;
          }),
    );
    await flush();
    source().emit("hello", { epoch: "e1", lastSeq: 0 });
    source().emit("error");
    await vi.advanceTimersByTimeAsync(10000);
    source(1).emit("open");
    source(1).emit("entry", entry(1));
    source(1).emit("entry", entry(2));

    release(
      json(200, {
        epoch: "e1",
        entries: [entry(1), entry(2), entry(3)],
        lastSeq: 3,
      }),
    );
    await flush();

    expect(seqsOf(store)).toEqual([1, 2, 3]);
  });

  it("does not report polling when a poll finishes after the stream is live", async () => {
    let release: (value: Response) => void = () => undefined;
    const { statuses, source } = setup((_url, method) =>
      method === "POST"
        ? json(200, {})
        : new Promise<Response>((resolve) => {
            release = resolve;
          }),
    );
    await flush();
    source().emit("error");
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(8000);
    source(1).emit("open");
    expect(statuses().at(-1)).toBe("live");

    release(json(200, { epoch: "e1", entries: [], lastSeq: 0 }));
    await flush();

    expect(statuses().at(-1)).toBe("live");
  });

  it("keeps browser records when a reset event changes the epoch", async () => {
    const store = createEntryStore({ maxEntries: 100 });
    const { source } = setup(defaultHandler, store);
    await flush();
    source().emit("hello", { epoch: "e1", lastSeq: 0 });
    source().emit("entry", entry(1));
    store.append([{ ...entry(-1), kind: "slot", session: null }]);

    source().emit("reset", { epoch: "e2" });

    expect(seqsOf(store)).toEqual([-1]);
    expect(store.snapshot().epoch).toBe("e2");
    expect(store.snapshot().lastSeq).toBe(0);
  });

  it("keeps browser records when a poll reveals a new epoch", async () => {
    const store = createEntryStore({ maxEntries: 100 });
    store.reset("e1");
    store.append([entry(1), { ...entry(-1), kind: "slot", session: null }]);
    const { source } = setup(
      (_url, method) =>
        method === "POST"
          ? json(200, {})
          : json(200, { epoch: "e2", entries: [], lastSeq: 0 }),
      store,
    );
    await flush();
    source().emit("error");

    await vi.advanceTimersByTimeAsync(2000);

    expect(seqsOf(store)).toEqual([-1]);
  });
});
