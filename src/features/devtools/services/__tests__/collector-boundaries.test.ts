// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MINUTE_MS,
  addEntry,
  createClock,
  createHexRandom,
  entryInput,
  seqsFor,
} from "./collector-helpers";

async function makeCollector(limits?: Record<string, number>) {
  const { createCollector } = await import("../collector");
  const clock = createClock();
  const collector = createCollector({
    now: clock.now,
    random: createHexRandom(),
    limits,
  });
  return { collector, clock };
}

function bytesOf(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

describe("a loopback read merges the buffers by seq", () => {
  it("returns an older unattributed entry before the session's newer one", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, null);
    addEntry(collector, a);

    expect(seqsFor(collector, a, true)).toEqual([1, 2]);
  });

  it("interleaves unattributed and session entries in seq order", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, null);
    addEntry(collector, a);
    addEntry(collector, null);
    addEntry(collector, a);

    expect(seqsFor(collector, a, true)).toEqual([1, 2, 3, 4]);
  });

  it("applies since and limit to the merged list", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, null);
    addEntry(collector, a);
    addEntry(collector, null);
    addEntry(collector, a);

    const after = collector.entriesFor(a, {
      since: 2,
      limit: 100,
      loopback: true,
    });
    const limited = collector.entriesFor(a, {
      since: 0,
      limit: 3,
      loopback: true,
    });

    expect(after.entries.map((entry) => entry.seq)).toEqual([3, 4]);
    expect(after.lastSeq).toBe(4);
    expect(limited.entries.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(limited.lastSeq).toBe(3);
  });
});

describe("entry byte cap boundary", () => {
  it("keeps an entry whose data is exactly 32768 bytes", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const data = { t: "x".repeat(32_760) };
    expect(bytesOf(data)).toBe(32_768);
    addEntry(collector, a, data);

    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;

    expect(entry.data).toEqual(data);
  });

  it("truncates an entry whose data is 32769 bytes", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const data = { t: "x".repeat(32_761) };
    expect(bytesOf(data)).toBe(32_769);
    addEntry(collector, a, data);

    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;

    expect(entry.data).toEqual({
      truncated: true,
      bytes: 32_769,
      preview: `{"t":"${"x".repeat(194)}`,
    });
  });

  it("stores an entry with undefined data without failing", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const seq = collector.reserve();

    expect(() =>
      collector.insert(seq, { ...entryInput(a), data: undefined }),
    ).not.toThrow();

    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;
    expect(entry.seq).toBe(1);
    expect(entry.data).toBeUndefined();
  });
});

describe("session byte budget boundary", () => {
  async function entrySize() {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, a, { t: "y".repeat(500) });
    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;
    return bytesOf(entry);
  }

  it("keeps both entries when the session holds exactly its budget", async () => {
    const size = await entrySize();
    const { collector } = await makeCollector({ maxBytesPerSession: size * 2 });
    const a = collector.openSession();
    addEntry(collector, a, { t: "y".repeat(500) });
    addEntry(collector, a, { t: "y".repeat(500) });

    expect(seqsFor(collector, a)).toEqual([1, 2]);
  });

  it("drops the oldest entry when the session is one byte over its budget", async () => {
    const size = await entrySize();
    const { collector } = await makeCollector({
      maxBytesPerSession: size * 2 - 1,
    });
    const a = collector.openSession();
    addEntry(collector, a, { t: "y".repeat(500) });
    addEntry(collector, a, { t: "y".repeat(500) });

    expect(seqsFor(collector, a)).toEqual([2]);
  });
});

describe("request bindings follow their session", () => {
  it("forgets a binding when its session is evicted", async () => {
    const { collector, clock } = await makeCollector();
    const first = collector.openSession();
    collector.bindRequest("req-1", first);
    expect(collector.sessionOfRequest("req-1")).toBe(first);
    for (let index = 0; index < 8; index += 1) {
      clock.advance(1000);
      collector.openSession();
    }

    expect(collector.hasSession(first)).toBe(false);
    expect(collector.sessionOfRequest("req-1")).toBeNull();
  });

  it("forgets a binding when its session is swept, and keeps another session's", async () => {
    const { collector, clock } = await makeCollector();
    const old = collector.openSession();
    collector.bindRequest("req-old", old);
    clock.advance(20 * MINUTE_MS);
    const young = collector.openSession();
    collector.bindRequest("req-young", young);
    clock.advance(11 * MINUTE_MS);

    collector.sweep();

    expect(collector.sessionOfRequest("req-old")).toBeNull();
    expect(collector.sessionOfRequest("req-young")).toBe(young);
  });

  it("answers null for a null request id", async () => {
    const { collector } = await makeCollector();
    collector.openSession();

    expect(collector.sessionOfRequest(null)).toBeNull();
  });
});

describe("unattributed buffer boundary", () => {
  it("keeps exactly 500 unattributed entries and drops the oldest at 501", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    for (let index = 0; index < 500; index += 1) {
      addEntry(collector, null);
    }
    const atLimit = seqsFor(collector, a, true);
    addEntry(collector, null);
    const overLimit = seqsFor(collector, a, true);

    expect(atLimit).toHaveLength(500);
    expect(atLimit[0]).toBe(1);
    expect(overLimit).toHaveLength(500);
    expect(overLimit[0]).toBe(2);
    expect(overLimit[499]).toBe(501);
  });

  it("honours an unattributedMax override of 3", async () => {
    const { collector } = await makeCollector({ unattributedMax: 3 });
    const a = collector.openSession();
    for (let index = 0; index < 4; index += 1) {
      addEntry(collector, null);
    }

    expect(seqsFor(collector, a, true)).toEqual([2, 3, 4]);
  });
});

describe("truncated entry storage", () => {
  it("stores a truncated entry as a small entry that fits a tight session byte budget", async () => {
    const { collector } = await makeCollector({ maxBytesPerSession: 2000 });
    const a = collector.openSession();
    addEntry(collector, a, { t: "x".repeat(40_000) });
    addEntry(collector, a);

    expect(seqsFor(collector, a)).toEqual([1, 2]);
  });

  it("keeps the other fields of a truncated entry", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const seq = collector.reserve();
    collector.insert(
      seq,
      entryInput(a, { t: "x".repeat(40_000) }, { kind: "event", page: "/p" }),
    );

    const [stored] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;

    expect(stored).toMatchObject({
      seq: 1,
      session: a,
      kind: "event",
      page: "/p",
    });
  });

  it("notifies subscribers with the truncated entry", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const seen: unknown[] = [];
    collector.subscribe((published) => seen.push(published.data));
    addEntry(collector, a, { t: "x".repeat(40_000) });

    expect(seen).toEqual([
      {
        truncated: true,
        bytes: 40_008,
        preview: `{"t":"${"x".repeat(194)}`,
      },
    ]);
  });

  it("truncates an unattributed entry the same way", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, null, { t: "x".repeat(40_000) });

    const [stored] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: true,
    }).entries;

    expect(stored.data).toEqual({
      truncated: true,
      bytes: 40_008,
      preview: `{"t":"${"x".repeat(194)}`,
    });
  });
});
