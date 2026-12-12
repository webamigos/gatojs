// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCollector } from "@/features/devtools/services/instance";
import {
  addEntry,
  corsHeaderNames,
  devtoolsRequest,
  parseServerEvents,
  stubDevelopment,
} from "@/features/devtools/services/__tests__/request-helpers";
import { GET } from "../stream/route";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const MINUTE_MS = 60_000;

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
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

interface OpenStream {
  response: Response;
  abort: () => void;
  text: () => string;
}

async function openStream(
  query: string,
  sessionId: string,
  options: { lastEventId?: string; forwardedFor?: string } = {},
): Promise<OpenStream> {
  const controller = new AbortController();
  const response = await GET(
    devtoolsRequest(`stream${query}`, {
      cookie: sessionId,
      signal: controller.signal,
      ...options,
    }),
  );
  let received = "";
  if (response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const pump = async (): Promise<void> => {
      const chunk = await reader.read();
      if (chunk.done) {
        return;
      }
      received += decoder.decode(chunk.value, { stream: true });
      await pump();
    };
    pump().catch(() => undefined);
  }
  return { response, abort: () => controller.abort(), text: () => received };
}

function entryIds(text: string): (string | null)[] {
  return parseServerEvents(text)
    .filter((event) => event.event === "entry")
    .map((event) => event.id);
}

function seed(sessionId: string, count: number): void {
  for (let index = 0; index < count; index += 1) {
    addEntry(sessionId);
  }
}

describe("GET stream response", () => {
  it("is an event stream with no-store, no-transform and no CORS header", async () => {
    const sessionId = getCollector().openSession();

    const { response, abort } = await openStream("", sessionId);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/event-stream/);
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
    expect(corsHeaderNames(response)).toEqual([]);
    abort();
  });

  it("starts with the retry line and then the hello event", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    seed(sessionId, 10);

    const { text, abort } = await openStream("", sessionId);
    await vi.advanceTimersByTimeAsync(100);

    expect(text().startsWith("retry: 1000\n")).toBe(true);
    expect(text()).toContain(
      `event: hello\ndata: {"epoch":"${collector.epoch}","lastSeq":10}`,
    );
    expect(text().indexOf("retry: 1000")).toBeLessThan(
      text().indexOf("event: hello"),
    );
    abort();
  });

  it("sends entries as id epoch:seq, event entry and a JSON data line", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(sessionId, { marker: "first" });

    const { text, abort } = await openStream("", sessionId);
    await vi.advanceTimersByTimeAsync(100);

    const [entry] = parseServerEvents(text()).filter(
      (event) => event.event === "entry",
    );
    expect(entry.id).toBe(`${collector.epoch}:1`);
    expect(JSON.parse(String(entry.data))).toMatchObject({
      seq: 1,
      kind: "command",
      session: sessionId,
      data: { marker: "first" },
    });
    abort();
  });
});

describe("GET stream resume", () => {
  it("resumes after the seq of a Last-Event-ID with the current epoch", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    seed(sessionId, 10);

    const { text, abort } = await openStream("", sessionId, {
      lastEventId: `${collector.epoch}:7`,
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(text())).toEqual([
      `${collector.epoch}:8`,
      `${collector.epoch}:9`,
      `${collector.epoch}:10`,
    ]);
    expect(text()).not.toContain("event: reset");
    abort();
  });

  it.each(["old:7", "garbage", "7", ":7", "old:"])(
    "sends reset and replays from seq 1 for Last-Event-ID %j",
    async (lastEventId) => {
      const collector = getCollector();
      const sessionId = collector.openSession();
      seed(sessionId, 10);

      const { text, abort } = await openStream("", sessionId, { lastEventId });
      await vi.advanceTimersByTimeAsync(100);

      const events = parseServerEvents(text());
      const reset = events.findIndex((event) => event.event === "reset");
      const firstEntry = events.findIndex((event) => event.event === "entry");
      expect(events[reset].data).toBe(`{"epoch":"${collector.epoch}"}`);
      expect(reset).toBeLessThan(firstEntry);
      expect(entryIds(text())).toEqual([
        `${collector.epoch}:1`,
        `${collector.epoch}:2`,
        `${collector.epoch}:3`,
        `${collector.epoch}:4`,
        `${collector.epoch}:5`,
        `${collector.epoch}:6`,
        `${collector.epoch}:7`,
        `${collector.epoch}:8`,
        `${collector.epoch}:9`,
        `${collector.epoch}:10`,
      ]);
      abort();
    },
  );

  it("uses since when there is no Last-Event-ID", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    seed(sessionId, 10);

    const { text, abort } = await openStream("?since=5", sessionId);
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(text())).toEqual([
      `${collector.epoch}:6`,
      `${collector.epoch}:7`,
      `${collector.epoch}:8`,
      `${collector.epoch}:9`,
      `${collector.epoch}:10`,
    ]);
    expect(text()).not.toContain("event: reset");
    abort();
  });

  it("prefers a valid Last-Event-ID over since", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    seed(sessionId, 10);

    const { text, abort } = await openStream("?since=2", sessionId, {
      lastEventId: `${collector.epoch}:8`,
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(text())).toEqual([
      `${collector.epoch}:9`,
      `${collector.epoch}:10`,
    ]);
    abort();
  });
});

describe("GET stream isolation", () => {
  it("never sends session A's entries to session B whatever since says", async () => {
    const collector = getCollector();
    const sessionA = collector.openSession();
    const sessionB = collector.openSession();
    seed(sessionA, 3);
    addEntry(sessionB, { owner: "b" });

    const streamB = await openStream("?since=0", sessionB);
    const streamBNegative = await openStream("?since=-10", sessionB);
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(streamB.text())).toEqual([`${collector.epoch}:4`]);
    expect(entryIds(streamBNegative.text())).toEqual([`${collector.epoch}:4`]);
    expect(streamB.text()).not.toContain('"owner":"a"');
    streamB.abort();
    streamBNegative.abort();
  });

  it("delivers live entries of the caller only", async () => {
    const collector = getCollector();
    const sessionA = collector.openSession();
    const sessionB = collector.openSession();
    const streamA = await openStream("", sessionA);
    await vi.advanceTimersByTimeAsync(100);

    addEntry(sessionB, { owner: "b" });
    addEntry(sessionA, { owner: "a" });
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(streamA.text())).toEqual([`${collector.epoch}:2`]);
    streamA.abort();
  });

  it("hides unattributed entries without a loopback peer", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(null);

    const { text, abort } = await openStream("", sessionId);
    await vi.advanceTimersByTimeAsync(100);
    addEntry(null);
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(text())).toEqual([]);
    abort();
  });

  it("shows unattributed entries with a loopback peer", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    addEntry(null);

    const { text, abort } = await openStream("", sessionId, {
      forwardedFor: "127.0.0.1",
    });
    await vi.advanceTimersByTimeAsync(100);
    addEntry(null);
    await vi.advanceTimersByTimeAsync(100);

    expect(entryIds(text())).toEqual([
      `${collector.epoch}:1`,
      `${collector.epoch}:2`,
    ]);
    abort();
  });
});

describe("GET stream timers", () => {
  it("sends a heartbeat comment every 5 seconds and not before", async () => {
    const sessionId = getCollector().openSession();

    const { text, abort } = await openStream("", sessionId);
    await vi.advanceTimersByTimeAsync(4900);
    const early = text();
    await vi.advanceTimersByTimeAsync(100);
    const atFive = text();
    await vi.advanceTimersByTimeAsync(5000);
    const atTen = text();

    expect(early).not.toContain(": heartbeat");
    expect(atFive.split(": heartbeat\n").length - 1).toBe(1);
    expect(atTen.split(": heartbeat\n").length - 1).toBe(2);
    abort();
  });

  it("clears every timer when the request aborts", async () => {
    const sessionId = getCollector().openSession();
    const { abort } = await openStream("", sessionId);
    await vi.advanceTimersByTimeAsync(200);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends nothing after the request aborts", async () => {
    const sessionId = getCollector().openSession();
    const { text, abort } = await openStream("", sessionId);
    await vi.advanceTimersByTimeAsync(100);
    abort();
    await vi.advanceTimersByTimeAsync(0);
    const atAbort = text();

    addEntry(sessionId);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(text()).toBe(atAbort);
  });

  it("renews the session on every tick so an open stream keeps it alive", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const { abort } = await openStream("", sessionId);

    await vi.advanceTimersByTimeAsync(31 * MINUTE_MS);
    collector.sweep();

    expect(collector.hasSession(sessionId)).toBe(true);
    abort();
  });
});

describe("GET stream guard", () => {
  it("answers 401 without a cookie", async () => {
    const response = await GET(devtoolsRequest("stream"));

    expect(response.status).toBe(401);
  });

  it("answers 401 for an expired session", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    vi.setSystemTime(new Date(1_700_000_000_000 + 31 * MINUTE_MS));
    collector.sweep();

    const response = await GET(
      devtoolsRequest("stream", { cookie: sessionId }),
    );

    expect(response.status).toBe(401);
  });
});
