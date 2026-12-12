// @vitest-environment node
import { describe, expect, it } from "vitest";
import { test, fc } from "@fast-check/vitest";
import {
  MINUTE_MS,
  addEntry,
  createClock,
  createHexRandom,
  entryInput,
  seqsFor,
} from "./collector-helpers";

async function makeCollector(
  limits?: Record<string, number>,
  clock = createClock(),
) {
  const { createCollector } = await import("../collector");
  const collector = createCollector({
    now: clock.now,
    random: createHexRandom(),
    limits,
  });
  return { collector, clock };
}

describe("collector entries per session", () => {
  it("returns each session its own entries and never another session's", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const b = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, a);
    addEntry(collector, b);
    addEntry(collector, null);

    expect(seqsFor(collector, a)).toEqual([1, 2]);
    expect(seqsFor(collector, b)).toEqual([3]);
  });

  it("adds the unattributed entries only for a loopback reader", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const b = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, a);
    addEntry(collector, b);
    addEntry(collector, null);

    expect(seqsFor(collector, a, true)).toEqual([1, 2, 4]);
    expect(seqsFor(collector, a, false)).toEqual([1, 2]);
  });

  it("returns nothing for a session id that was never opened", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, a);

    expect(seqsFor(collector, "f".repeat(32))).toEqual([]);
  });

  it("never returns an entry stored for a session that was never opened", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, "e".repeat(32), { secret: "ghost" });

    expect(seqsFor(collector, a, true)).toEqual([]);
    expect(seqsFor(collector, "e".repeat(32), true)).toEqual([]);
  });

  it("starts the sequence at 1 and increases it by one across all buffers", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();

    expect([
      collector.reserve(),
      collector.reserve(),
      collector.reserve(),
    ]).toEqual([1, 2, 3]);
    addEntry(collector, a);
    expect(collector.reserve()).toBe(5);
  });

  it("returns only entries after since, and at most limit of them, oldest first", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    for (let index = 0; index < 5; index += 1) {
      addEntry(collector, a, { n: index });
    }

    const afterTwo = collector.entriesFor(a, {
      since: 2,
      limit: 100,
      loopback: false,
    });
    const limited = collector.entriesFor(a, {
      since: 0,
      limit: 2,
      loopback: false,
    });

    expect(afterTwo.entries.map((entry) => entry.seq)).toEqual([3, 4, 5]);
    expect(limited.entries.map((entry) => entry.seq)).toEqual([1, 2]);
  });

  it("reports the last sequence it returned and its own epoch", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, null);

    const result = collector.entriesFor(a, {
      since: 0,
      limit: 100,
      loopback: true,
    });

    expect(result.lastSeq).toBe(2);
    expect(result.epoch).toBe(collector.epoch);
  });

  it("keeps lastSeq per session: another session's entries do not move it", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const b = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, b);
    addEntry(collector, b);
    addEntry(collector, a);
    addEntry(collector, b);

    const forA = collector.entriesFor(a, {
      since: 0,
      limit: 100,
      loopback: false,
    });
    const forB = collector.entriesFor(b, {
      since: 0,
      limit: 100,
      loopback: false,
    });

    expect(forA.entries.map((entry) => entry.seq)).toEqual([1, 4]);
    expect(forA.lastSeq).toBe(4);
    expect(forB.lastSeq).toBe(5);
  });

  it("does not let unattributed entries move lastSeq of a non-loopback read", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, null);
    addEntry(collector, null);

    const result = collector.entriesFor(a, {
      since: 0,
      limit: 100,
      loopback: false,
    });

    expect(result.lastSeq).toBe(1);
  });

  it("returns since as lastSeq when nothing is returned", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const b = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, b);
    addEntry(collector, b);

    const caughtUp = collector.entriesFor(a, {
      since: 1,
      limit: 100,
      loopback: false,
    });
    const stranger = collector.entriesFor("f".repeat(32), {
      since: 7,
      limit: 100,
      loopback: false,
    });
    const fresh = collector.entriesFor(collector.openSession(), {
      since: 0,
      limit: 100,
      loopback: false,
    });

    expect(caughtUp.entries).toEqual([]);
    expect(caughtUp.lastSeq).toBe(1);
    expect(stranger.lastSeq).toBe(7);
    expect(fresh.lastSeq).toBe(0);
  });

  it("stamps entries with the clock's time and the attribution it was given", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const seq = collector.reserve();
    collector.insert(
      seq,
      entryInput(
        a,
        { n: 1 },
        { requestId: "req-1", page: "/dashboard", kind: "event", module: null },
      ),
    );

    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;

    expect(entry).toMatchObject({
      seq: 1,
      at: "2023-11-14T22:13:20.000Z",
      session: a,
      requestId: "req-1",
      page: "/dashboard",
      kind: "event",
      data: { n: 1 },
    });
  });

  it("gives two collectors different epochs", async () => {
    const { createCollector } = await import("../collector");
    const clock = createClock();
    const random = createHexRandom();
    const first = createCollector({ now: clock.now, random });
    clock.advance(1000);
    const second = createCollector({ now: clock.now, random });

    expect(first.epoch).not.toBe(second.epoch);
    expect(first.epoch).toBe(first.epoch);
    expect(first.epoch.length).toBeGreaterThan(0);
  });

  it("clears one session's entries and leaves the others and the unattributed ones", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const b = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, b);
    addEntry(collector, null);

    collector.clear(a, false);

    expect(seqsFor(collector, a, true)).toEqual([3]);
    expect(seqsFor(collector, b)).toEqual([2]);
  });

  it("clears the unattributed buffer only when the clearing reader is loopback", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, null);

    collector.clear(a, true);

    expect(seqsFor(collector, a, true)).toEqual([]);
    expect(collector.reserve()).toBe(3);
  });

  it("ignores a clear for a stranger session id", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, a);
    addEntry(collector, null);

    collector.clear("d".repeat(32), true);

    expect(seqsFor(collector, a, true)).toEqual([1, 2]);
  });
});

describe("collector limits", () => {
  it("keeps 2000 entries per session and drops the oldest at 2001", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    for (let index = 0; index < 2001; index += 1) {
      addEntry(collector, a, { n: index });
    }

    const seqs = seqsFor(collector, a);

    expect(seqs).toHaveLength(2000);
    expect(seqs[0]).toBe(2);
    expect(seqs[1999]).toBe(2001);
  });

  it("keeps all 2000 entries when exactly 2000 arrive", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    for (let index = 0; index < 2000; index += 1) {
      addEntry(collector, a, { n: index });
    }

    const seqs = seqsFor(collector, a);

    expect(seqs).toHaveLength(2000);
    expect(seqs[0]).toBe(1);
  });

  test.prop([fc.integer({ min: 0, max: 40 })])(
    "a ring of 5 holds exactly the newest min(n, 5) entries in order",
    async (count) => {
      const { collector } = await makeCollector({ maxEntriesPerSession: 5 });
      const a = collector.openSession();
      for (let index = 0; index < count; index += 1) {
        addEntry(collector, a);
      }

      const seqs = seqsFor(collector, a);

      expect(seqs).toHaveLength(Math.min(count, 5));
      expect(seqs.at(-1)).toBe(count === 0 ? undefined : count);
      expect(seqs).toEqual([...seqs].sort((left, right) => left - right));
      expect(new Set(seqs).size).toBe(seqs.length);
      if (seqs.length > 0) {
        expect(seqs[0]).toBe(count - seqs.length + 1);
      }
    },
  );

  it("stores an entry over 32768 bytes as truncated data with its size and a 200 character preview (20 keys of 2000 characters)", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const data = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`k${index}`, "x".repeat(2000)]),
    );
    addEntry(collector, a, data);

    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;

    expect(entry.data).toEqual({
      truncated: true,
      bytes: 40_171,
      preview: `{"k0":"${"x".repeat(193)}`,
    });
  });

  it("counts UTF-8 bytes, not characters, for the entry cap", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const data = Object.fromEntries(
      Array.from({ length: 6 }, (_, index) => [`k${index}`, "漢".repeat(2000)]),
    );
    addEntry(collector, a, data);

    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;

    expect(entry.data).toEqual({
      truncated: true,
      bytes: 36_049,
      preview: `{"k0":"${"漢".repeat(193)}`,
    });
  });

  it("keeps an entry of about 30000 bytes as it is", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const data = Object.fromEntries(
      Array.from({ length: 15 }, (_, index) => [`k${index}`, "y".repeat(2000)]),
    );
    addEntry(collector, a, data);

    const [entry] = collector.entriesFor(a, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;

    expect(entry.data).toEqual(data);
  });

  it("drops the oldest entries first when a session passes 5 MB", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const data = Object.fromEntries(
      Array.from({ length: 15 }, (_, index) => [`k${index}`, "z".repeat(2000)]),
    );
    for (let index = 0; index < 200; index += 1) {
      addEntry(collector, a, data);
    }

    const seqs = seqsFor(collector, a);

    expect(seqs.at(-1)).toBe(200);
    expect(seqs.length).toBeGreaterThan(150);
    expect(seqs.length).toBeLessThan(176);
    expect(seqs[0]).toBe(200 - seqs.length + 1);
  });

  it("keeps the newest 500 unattributed entries", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    for (let index = 0; index < 501; index += 1) {
      addEntry(collector, null, { n: index });
    }

    const seqs = seqsFor(collector, a, true);

    expect(seqs).toHaveLength(500);
    expect(seqs[0]).toBe(2);
    expect(seqs[499]).toBe(501);
  });

  it("keeps all 500 unattributed entries when exactly 500 arrive", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    for (let index = 0; index < 500; index += 1) {
      addEntry(collector, null, { n: index });
    }

    expect(seqsFor(collector, a, true)).toHaveLength(500);
  });

  it("honours a limits override", async () => {
    const { collector } = await makeCollector({ maxSessions: 2 });
    const first = collector.openSession();
    collector.openSession();
    collector.openSession();

    expect(collector.sessionCount()).toBe(2);
    expect(collector.hasSession(first)).toBe(false);
  });
});

describe("collector sessions", () => {
  it("opens 32 hex character ids that are distinct and known", async () => {
    const { collector } = await makeCollector();
    const first = collector.openSession();
    const second = collector.openSession();

    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).not.toBe(first);
    expect(collector.hasSession(first)).toBe(true);
    expect(collector.hasSession(second)).toBe(true);
    expect(collector.hasSession("0".repeat(32))).toBe(false);
  });

  it("keeps 8 sessions and evicts the least recently opened one at the ninth", async () => {
    const { collector, clock } = await makeCollector();
    const ids: string[] = [];
    for (let index = 0; index < 8; index += 1) {
      ids.push(collector.openSession());
      clock.advance(1000);
    }

    expect(collector.sessionCount()).toBe(8);
    expect(ids.every((id) => collector.hasSession(id))).toBe(true);

    const ninth = collector.openSession();

    expect(collector.sessionCount()).toBe(8);
    expect(collector.hasSession(ids[0])).toBe(false);
    expect(collector.hasSession(ids[1])).toBe(true);
    expect(collector.hasSession(ninth)).toBe(true);
  });

  it("evicts the least recently used session: a renewed one survives", async () => {
    const { collector, clock } = await makeCollector();
    const ids: string[] = [];
    for (let index = 0; index < 8; index += 1) {
      ids.push(collector.openSession());
      clock.advance(1000);
    }
    expect(collector.renewSession(ids[0])).toBe(true);
    clock.advance(1000);

    collector.openSession();

    expect(collector.hasSession(ids[0])).toBe(true);
    expect(collector.hasSession(ids[1])).toBe(false);
  });

  it("drops an evicted session's entries", async () => {
    const { collector, clock } = await makeCollector();
    const first = collector.openSession();
    addEntry(collector, first);
    for (let index = 0; index < 8; index += 1) {
      clock.advance(1000);
      collector.openSession();
    }

    expect(seqsFor(collector, first)).toEqual([]);
  });

  it("renews only a known session", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();

    expect(collector.renewSession(a)).toBe(true);
    expect(collector.renewSession("c".repeat(32))).toBe(false);
  });

  it("removes a session idle for 30 minutes and 1 second after a sweep", async () => {
    const { collector, clock } = await makeCollector();
    const a = collector.openSession();
    addEntry(collector, a);

    clock.advance(30 * MINUTE_MS + 1000);
    collector.sweep();

    expect(collector.hasSession(a)).toBe(false);
    expect(collector.sessionCount()).toBe(0);
    expect(seqsFor(collector, a, true)).toEqual([]);
  });

  it("keeps a session idle for 29 minutes after a sweep", async () => {
    const { collector, clock } = await makeCollector();
    const a = collector.openSession();

    clock.advance(29 * MINUTE_MS);
    collector.sweep();

    expect(collector.hasSession(a)).toBe(true);
  });

  it("keeps a session idle for exactly the 30 minute TTL", async () => {
    const { collector, clock } = await makeCollector();
    const a = collector.openSession();

    clock.advance(30 * MINUTE_MS);
    collector.sweep();

    expect(collector.hasSession(a)).toBe(true);
  });

  it("restarts the idle time when a session is renewed", async () => {
    const { collector, clock } = await makeCollector();
    const a = collector.openSession();
    clock.advance(20 * MINUTE_MS);
    collector.renewSession(a);
    clock.advance(20 * MINUTE_MS);
    collector.sweep();
    expect(collector.hasSession(a)).toBe(true);

    clock.advance(11 * MINUTE_MS);
    collector.sweep();

    expect(collector.hasSession(a)).toBe(false);
  });

  it("sweeps only the expired session and keeps a younger one", async () => {
    const { collector, clock } = await makeCollector();
    const old = collector.openSession();
    clock.advance(20 * MINUTE_MS);
    const young = collector.openSession();
    clock.advance(11 * MINUTE_MS);

    collector.sweep();

    expect(collector.hasSession(old)).toBe(false);
    expect(collector.hasSession(young)).toBe(true);
    expect(collector.sessionCount()).toBe(1);
  });
});

describe("collector request binding", () => {
  it("returns the session a request id was bound to and null for an unknown id", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const b = collector.openSession();
    collector.bindRequest("req-a", a);
    collector.bindRequest("req-b", b);

    expect(collector.sessionOfRequest("req-a")).toBe(a);
    expect(collector.sessionOfRequest("req-b")).toBe(b);
    expect(collector.sessionOfRequest("req-unknown")).toBeNull();
  });
});

describe("collector settled and track", () => {
  it("resolves at once when nothing is tracked", async () => {
    const { collector } = await makeCollector();

    await expect(collector.settled()).resolves.toBeUndefined();
  });

  it("waits for a tracked promise", async () => {
    const { collector } = await makeCollector();
    let release: () => void = () => undefined;
    collector.track(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    let settled = false;
    const waiting = collector.settled().then(() => {
      settled = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    release();
    await waiting;
    expect(settled).toBe(true);
  });
});

describe("collector subscribe", () => {
  it("delivers inserted entries to a listener in seq order", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const b = collector.openSession();
    const received: number[] = [];
    collector.subscribe((entry) => received.push(entry.seq));

    addEntry(collector, a);
    addEntry(collector, b);
    addEntry(collector, null);

    expect(received).toEqual([1, 2, 3]);
  });

  it("stops delivering after the returned unsubscribe", async () => {
    const { collector } = await makeCollector();
    const a = collector.openSession();
    const received: number[] = [];
    const stop = collector.subscribe((entry) => received.push(entry.seq));
    addEntry(collector, a);

    stop();
    addEntry(collector, a);

    expect(received).toEqual([1]);
  });
});
