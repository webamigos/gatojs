import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  createEntryStore,
  filterEntries,
  groupByRequest,
  unseenSeverity,
} from "../entry-store";

const entry = (overrides: Partial<DevtoolsEntry>): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
  ...overrides,
});

const seqs = (entries: DevtoolsEntry[]) => entries.map((item) => item.seq);

describe("entry store", () => {
  it("keeps entries in seq order whatever the append order", () => {
    const store = createEntryStore({ maxEntries: 10 });

    store.append([entry({ seq: 3 }), entry({ seq: 1 })]);
    store.append([entry({ seq: 2 })]);

    expect(seqs(store.snapshot().entries)).toEqual([1, 2, 3]);
  });

  it("drops the oldest entries past maxEntries", () => {
    const store = createEntryStore({ maxEntries: 3 });

    store.append([1, 2, 3, 4].map((seq) => entry({ seq })));

    expect(seqs(store.snapshot().entries)).toEqual([2, 3, 4]);
  });

  it("keeps exactly maxEntries entries without dropping any", () => {
    const store = createEntryStore({ maxEntries: 3 });

    store.append([1, 2, 3].map((seq) => entry({ seq })));

    expect(seqs(store.snapshot().entries)).toEqual([1, 2, 3]);
  });

  it("drops the oldest across several appends", () => {
    const store = createEntryStore({ maxEntries: 2 });

    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);
    store.append([entry({ seq: 3 })]);

    expect(seqs(store.snapshot().entries)).toEqual([2, 3]);
  });

  it("starts empty with no epoch and lastSeq 0", () => {
    const store = createEntryStore({ maxEntries: 5 });

    expect(store.snapshot()).toEqual({
      epoch: null,
      entries: [],
      lastSeq: 0,
      counts: {},
    });
  });

  it("empties the store and sets the epoch on reset", () => {
    const store = createEntryStore({ maxEntries: 5 });
    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);

    store.reset("e2");

    expect(store.snapshot()).toEqual({
      epoch: "e2",
      entries: [],
      lastSeq: 0,
      counts: {},
    });
  });

  it("takes the seqs of a new epoch after reset", () => {
    const store = createEntryStore({ maxEntries: 5 });
    store.append([entry({ seq: 7 })]);
    store.reset("e2");

    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);

    expect(store.snapshot().lastSeq).toBe(2);
  });

  it("counts entries per kind", () => {
    const store = createEntryStore({ maxEntries: 10 });

    store.append([
      entry({ seq: 1, kind: "command" }),
      entry({ seq: 2, kind: "event" }),
      entry({ seq: 3, kind: "command" }),
    ]);

    expect(store.snapshot().counts).toEqual({ command: 2, event: 1 });
  });

  it("empties entries on clear but keeps lastSeq and the epoch", () => {
    const store = createEntryStore({ maxEntries: 10 });
    store.reset("e1");
    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);

    store.clear();

    expect(store.snapshot()).toEqual({
      epoch: "e1",
      entries: [],
      lastSeq: 2,
      counts: {},
    });
  });

  it("tracks the highest server seq as lastSeq", () => {
    const store = createEntryStore({ maxEntries: 10 });

    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);

    expect(store.snapshot().lastSeq).toBe(2);
  });

  it("does not move lastSeq for browser records with negative seqs", () => {
    const store = createEntryStore({ maxEntries: 10 });
    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);

    store.append([
      entry({ seq: -1, session: null }),
      entry({ seq: -2, session: null }),
    ]);

    expect(store.snapshot().lastSeq).toBe(2);
    expect(store.snapshot().entries).toHaveLength(4);
  });

  it("does not move lastSeq for seq 0", () => {
    const store = createEntryStore({ maxEntries: 10 });

    store.append([entry({ seq: 0 })]);

    expect(store.snapshot().lastSeq).toBe(0);
  });

  it("moves lastSeq to a later server entry after browser records", () => {
    const store = createEntryStore({ maxEntries: 10 });
    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);
    store.append([entry({ seq: -1 }), entry({ seq: -2 })]);

    store.append([entry({ seq: 3 })]);

    expect(store.snapshot().lastSeq).toBe(3);
  });

  it("keeps lastSeq when only browser records remain after the cap", () => {
    const store = createEntryStore({ maxEntries: 2 });
    store.append([entry({ seq: 5 })]);

    store.append([entry({ seq: -1 }), entry({ seq: -2 })]);

    expect(store.snapshot().lastSeq).toBe(5);
  });

  it("does not move lastSeq backwards for an older server entry", () => {
    const store = createEntryStore({ maxEntries: 10 });
    store.append([entry({ seq: 5 })]);

    store.append([entry({ seq: 3 })]);

    expect(store.snapshot().lastSeq).toBe(5);
  });

  it("notifies subscribers once per append, reset and clear", () => {
    const store = createEntryStore({ maxEntries: 10 });
    const listener = vi.fn();
    store.subscribe(listener);

    store.append([entry({ seq: 1 }), entry({ seq: 2 })]);
    expect(listener).toHaveBeenCalledTimes(1);
    store.reset("e2");
    expect(listener).toHaveBeenCalledTimes(2);
    store.clear();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("stops notifying after unsubscribe and leaves other listeners", () => {
    const store = createEntryStore({ maxEntries: 10 });
    const removed = vi.fn();
    const kept = vi.fn();
    const unsubscribe = store.subscribe(removed);
    store.subscribe(kept);

    unsubscribe();
    store.append([entry({ seq: 1 })]);

    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  const positiveSeq = fc.integer({ min: 1, max: 1000 });
  const anySeq = fc.integer({ min: -1000, max: 1000 });

  test.prop([fc.uniqueArray(anySeq, { maxLength: 60 })])(
    "lastSeq is the highest seq of at least 1, or 0",
    (values) => {
      const store = createEntryStore({ maxEntries: 1000 });

      store.append(values.map((seq) => entry({ seq })));

      const positives = values.filter((seq) => seq >= 1);
      expect(store.snapshot().lastSeq).toBe(Math.max(0, ...positives));
    },
  );

  test.prop([fc.array(fc.array(anySeq, { maxLength: 8 }), { maxLength: 12 })])(
    "lastSeq never decreases between appends",
    (batches) => {
      const store = createEntryStore({ maxEntries: 5 });
      let previous = 0;

      for (const batch of batches) {
        store.append(batch.map((seq) => entry({ seq })));
        const { lastSeq } = store.snapshot();
        expect(lastSeq).toBeGreaterThanOrEqual(previous);
        previous = lastSeq;
      }
    },
  );

  test.prop([
    fc.integer({ min: 1, max: 10 }),
    fc.uniqueArray(positiveSeq, { maxLength: 40 }),
  ])("never holds more than maxEntries and keeps the newest", (max, values) => {
    const store = createEntryStore({ maxEntries: max });

    store.append(values.map((seq) => entry({ seq })));

    const kept = seqs(store.snapshot().entries);
    expect(kept.length).toBe(Math.min(max, values.length));
    expect(kept).toEqual([...kept].sort((a, b) => a - b));
    if (values.length > 0) {
      expect(kept[kept.length - 1]).toBe(Math.max(...values));
    }
  });

  test.prop([fc.uniqueArray(positiveSeq, { minLength: 1, maxLength: 40 })])(
    "keeps entries sorted by seq whatever the arrival order",
    (values) => {
      const store = createEntryStore({ maxEntries: 1000 });

      store.append(values.map((seq) => entry({ seq })));

      const kept = seqs(store.snapshot().entries);
      expect(kept).toEqual([...kept].sort((a, b) => a - b));
      expect(kept).toHaveLength(values.length);
    },
  );
});

describe("filterEntries", () => {
  const invite = entry({
    seq: 1,
    kind: "command",
    page: "/pl/users",
    data: { key: "users.invite" },
  });
  const rename = entry({
    seq: 2,
    kind: "event",
    page: "/en/accounts",
    data: { name: "acme.rename" },
  });

  it("matches text case-insensitively over the entry json", () => {
    expect(
      filterEntries([invite, rename], { text: "INVITE", page: null }),
    ).toEqual([invite]);
  });

  it("matches lower-case text against upper-case data", () => {
    const shouting = entry({ seq: 3, data: { key: "USERS.INVITE" } });

    expect(filterEntries([shouting], { text: "invite", page: null })).toEqual([
      shouting,
    ]);
  });

  it("returns everything for empty text and no page", () => {
    expect(filterEntries([invite, rename], { text: "", page: null })).toEqual([
      invite,
      rename,
    ]);
  });

  it("returns nothing when no entry matches the text", () => {
    expect(
      filterEntries([invite, rename], {
        text: "nothing-like-this",
        page: null,
      }),
    ).toEqual([]);
  });

  it("filters by kind", () => {
    expect(
      filterEntries([invite, rename], {
        kind: "event",
        text: "",
        page: null,
      }),
    ).toEqual([rename]);
  });

  it("strips the locale prefix of the entry page before comparing", () => {
    expect(
      filterEntries([invite, rename], { text: "", page: "/users" }),
    ).toEqual([invite]);
  });

  it("keeps an entry whose page has no locale prefix", () => {
    const plain = entry({ seq: 4, page: "/users" });

    expect(
      filterEntries([plain, rename], { text: "", page: "/users" }),
    ).toEqual([plain]);
  });

  it("does not strip a path segment that only starts like a locale", () => {
    const plugins = entry({ seq: 5, page: "/plugins" });

    expect(filterEntries([plugins], { text: "", page: "/ugins" })).toEqual([]);
  });

  it("combines kind, text and page", () => {
    const sameKindOtherPage = entry({
      seq: 6,
      kind: "command",
      page: "/pl/accounts",
      data: { key: "users.invite" },
    });
    const samePageOtherText = entry({
      seq: 7,
      kind: "command",
      page: "/pl/users",
      data: { key: "users.remove" },
    });

    expect(
      filterEntries([invite, rename, sameKindOtherPage, samePageOtherText], {
        kind: "command",
        text: "invite",
        page: "/users",
      }),
    ).toEqual([invite]);
  });

  it("does not mutate the input array", () => {
    const input = [invite, rename];

    filterEntries(input, { text: "invite", page: null });

    expect(input).toEqual([invite, rename]);
  });
});

describe("unseenSeverity", () => {
  const failedCommand = (seq: number) =>
    entry({ seq, kind: "command", data: { key: "a.b", success: false } });
  const slowQuery = (seq: number) =>
    entry({
      seq,
      kind: "query",
      requestId: "r1",
      durationMs: 150,
      data: { sql: "SELECT 1", durationMs: 150, target: null },
    });
  const fastQuery = (seq: number) =>
    entry({
      seq,
      kind: "query",
      requestId: "r1",
      durationMs: 3,
      data: { sql: "SELECT 1", durationMs: 3, target: null },
    });

  it("is error for a failed command after lastSeenSeq", () => {
    expect(unseenSeverity([failedCommand(5)], 4)).toBe("error");
  });

  it("is null for a successful command", () => {
    const ok = entry({
      seq: 5,
      kind: "command",
      data: { key: "a.b", success: true },
    });

    expect(unseenSeverity([ok], 0)).toBeNull();
  });

  it("is hint for only a slow query", () => {
    expect(unseenSeverity([slowQuery(5)], 0)).toBe("hint");
  });

  it("is null for a fast query", () => {
    expect(unseenSeverity([fastQuery(5)], 0)).toBeNull();
  });

  it("is hint for a repeated query shape within one request", () => {
    const repeated = [1, 2, 3, 4, 5].map((seq) =>
      entry({
        seq,
        kind: "query",
        requestId: "r9",
        durationMs: 1,
        data: { sql: `SELECT * FROM "User" WHERE id = ${seq}`, durationMs: 1 },
      }),
    );

    expect(unseenSeverity(repeated, 0)).toBe("hint");
  });

  it("is error when both a hint and an error are unseen", () => {
    expect(unseenSeverity([slowQuery(5), failedCommand(6)], 0)).toBe("error");
    expect(unseenSeverity([failedCommand(5), slowQuery(6)], 0)).toBe("error");
  });

  it("ignores entries at or before lastSeenSeq", () => {
    expect(unseenSeverity([failedCommand(5), slowQuery(4)], 5)).toBeNull();
  });

  it("counts the entry right after lastSeenSeq", () => {
    expect(unseenSeverity([failedCommand(6)], 5)).toBe("error");
  });

  it("ignores old errors when only a newer hint is unseen", () => {
    expect(unseenSeverity([failedCommand(3), slowQuery(8)], 5)).toBe("hint");
  });

  it("is error for an event subscriber with outcome error", () => {
    const failing = entry({
      seq: 2,
      kind: "event",
      data: {
        name: "x.y",
        rejected: null,
        subscribers: [
          { id: "a", outcome: "ok" },
          { id: "b", outcome: "error" },
        ],
      },
    });

    expect(unseenSeverity([failing], 0)).toBe("error");
  });

  it("is null for an event whose subscribers all succeeded or were queued", () => {
    const fine = entry({
      seq: 2,
      kind: "event",
      data: {
        name: "x.y",
        rejected: null,
        subscribers: [
          { id: "a", outcome: "ok" },
          { id: "b", outcome: "queued" },
        ],
      },
    });

    expect(unseenSeverity([fine], 0)).toBeNull();
  });

  it("is error for a rejected event", () => {
    const rejected = entry({
      seq: 2,
      kind: "event",
      data: { name: "x.y", rejected: "invalid-payload", subscribers: [] },
    });

    expect(unseenSeverity([rejected], 0)).toBe("error");
  });

  it("is error for a tenant-scope refusal but not for a bypass", () => {
    const refused = entry({
      seq: 2,
      kind: "tenant-scope",
      data: { model: "Member", operation: "findMany", outcome: "refused" },
    });
    const bypass = entry({
      seq: 3,
      kind: "tenant-scope",
      data: {
        model: "Member",
        operation: "findMany",
        outcome: "bypass",
        reason: "cron",
      },
    });

    expect(unseenSeverity([refused], 0)).toBe("error");
    expect(unseenSeverity([bypass], 0)).toBeNull();
  });

  it("is error for a log of level error but not warn", () => {
    const errorLog = entry({
      seq: 2,
      kind: "log",
      data: { level: "error", message: "boom", attributes: {} },
    });
    const warnLog = entry({
      seq: 3,
      kind: "log",
      data: { level: "warn", message: "hmm", attributes: {} },
    });

    expect(unseenSeverity([errorLog], 0)).toBe("error");
    expect(unseenSeverity([warnLog], 0)).toBeNull();
  });

  it("is null for an empty list", () => {
    expect(unseenSeverity([], 0)).toBeNull();
  });

  test.prop([fc.integer({ min: 0, max: 50 })])(
    "is null whenever lastSeenSeq covers every entry",
    (extra) => {
      const entries = [failedCommand(3), slowQuery(4), failedCommand(9)];

      expect(unseenSeverity(entries, 9 + extra)).toBeNull();
    },
  );
});

describe("groupByRequest", () => {
  it("keeps the first-seen order of requests and groups entries per request", () => {
    const a1 = entry({ seq: 1, requestId: "r1" });
    const b1 = entry({ seq: 2, requestId: "r2" });
    const a2 = entry({ seq: 3, requestId: "r1" });

    expect(groupByRequest([a1, b1, a2])).toEqual([
      { requestId: "r1", entries: [a1, a2] },
      { requestId: "r2", entries: [b1] },
    ]);
  });

  it("puts entries without a request id in their own group", () => {
    const a1 = entry({ seq: 1, requestId: "r1" });
    const loose1 = entry({ seq: 2, requestId: null });
    const b1 = entry({ seq: 3, requestId: "r2" });
    const loose2 = entry({ seq: 4, requestId: null });
    const a2 = entry({ seq: 5, requestId: "r1" });

    expect(groupByRequest([a1, loose1, b1, loose2, a2])).toEqual([
      { requestId: "r1", entries: [a1, a2] },
      { requestId: null, entries: [loose1, loose2] },
      { requestId: "r2", entries: [b1] },
    ]);
  });

  it("returns no groups for no entries", () => {
    expect(groupByRequest([])).toEqual([]);
  });
});

describe("entry store epoch and append listeners", () => {
  it("adopts an epoch without touching entries or lastSeq and notifies", () => {
    const store = createEntryStore({ maxEntries: 10 });
    store.append([entry({ seq: 4 })]);
    const before = store.snapshot();
    const listener = vi.fn();
    store.subscribe(listener);

    store.adoptEpoch("e7");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(before.epoch).toBeNull();
    expect(store.snapshot()).toEqual({
      epoch: "e7",
      entries: [entry({ seq: 4 })],
      lastSeq: 4,
      counts: { command: 1 },
    });
  });

  it("calls append listeners with the incoming entries only", () => {
    const store = createEntryStore({ maxEntries: 10 });
    const listener = vi.fn();
    store.onAppend(listener);

    store.append([entry({ seq: 1 })]);
    store.reset("e2");
    store.clear();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith([entry({ seq: 1 })]);
  });

  it("stops calling an append listener after its unsubscribe", () => {
    const store = createEntryStore({ maxEntries: 10 });
    const removed = vi.fn();
    const kept = vi.fn();
    const unsubscribe = store.onAppend(removed);
    store.onAppend(kept);

    unsubscribe();
    store.append([entry({ seq: 1 })]);

    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });
});

describe("filterEntries edges", () => {
  const onPage = (page: string | null) => entry({ seq: 1, page });

  it("treats a bare locale path as the root", () => {
    const bare = onPage("/pl");

    expect(filterEntries([bare], { text: "", page: "/" })).toEqual([bare]);
    expect(filterEntries([onPage("/")], { text: "", page: "/pl" })).toEqual([
      onPage("/"),
    ]);
  });

  it("does not strip a trailing two-letter segment", () => {
    const deep = onPage("/dashboard/ab");

    expect(filterEntries([deep], { text: "", page: "/dashboard" })).toEqual([]);
    expect(filterEntries([deep], { text: "", page: "/dashboard/ab" })).toEqual([
      deep,
    ]);
  });

  it("does not strip a longer first segment that starts like a locale", () => {
    const plugins = onPage("/plugins");

    expect(filterEntries([plugins], { text: "", page: "/plugins" })).toEqual([
      plugins,
    ]);
    expect(filterEntries([plugins], { text: "", page: "/ugins" })).toEqual([]);
  });

  it("excludes an entry without a page when a page filter is set", () => {
    expect(filterEntries([onPage(null)], { text: "", page: "/users" })).toEqual(
      [],
    );
  });

  it("keeps an entry without a page when no page filter is set", () => {
    expect(filterEntries([onPage(null)], { text: "", page: null })).toEqual([
      onPage(null),
    ]);
  });
});

describe("unseenSeverity edges", () => {
  const withData = (kind: string, data: unknown) =>
    entry({ seq: 5, kind, data });

  it.each(["command", "event", "tenant-scope", "log", "query"])(
    "does not throw and is null for %s with null, string or number data",
    (kind) => {
      expect(unseenSeverity([withData(kind, null)], 0)).toBeNull();
      expect(unseenSeverity([withData(kind, "failure")], 0)).toBeNull();
      expect(unseenSeverity([withData(kind, 42)], 0)).toBeNull();
    },
  );

  it("is null for an event without a rejected field and with ok subscribers", () => {
    const quiet = withData("event", {
      name: "x.y",
      subscribers: [{ id: "a", outcome: "ok" }],
    });

    expect(unseenSeverity([quiet], 0)).toBeNull();
  });

  it("is null for an event without subscribers or rejection", () => {
    expect(unseenSeverity([withData("event", {})], 0)).toBeNull();
  });

  it("is null for a module kind that looks like a failure", () => {
    const foreign = withData("acme.import", {
      success: false,
      level: "error",
      outcome: "refused",
    });

    expect(unseenSeverity([foreign], 0)).toBeNull();
  });

  it("is null for a slow successful command", () => {
    const slow = entry({
      seq: 5,
      kind: "command",
      durationMs: 900,
      data: { key: "a.b", success: true },
    });

    expect(unseenSeverity([slow], 0)).toBeNull();
  });

  it("is null for five commands of one request", () => {
    const commands = [1, 2, 3, 4, 5].map((seq) =>
      entry({
        seq,
        kind: "command",
        requestId: "r1",
        durationMs: 1,
        data: { key: "a.b", success: true },
      }),
    );

    expect(unseenSeverity(commands, 0)).toBeNull();
  });

  it("takes the duration of a query from its data over the entry", () => {
    const slowData = entry({
      seq: 5,
      kind: "query",
      requestId: "r1",
      durationMs: 1,
      data: { sql: "SELECT 1", durationMs: 150 },
    });

    expect(unseenSeverity([slowData], 0)).toBe("hint");
  });

  it("falls back to the entry duration when the data has none", () => {
    const slowEntry = entry({
      seq: 5,
      kind: "query",
      requestId: "r1",
      durationMs: 150,
      data: { sql: "SELECT 1" },
    });

    expect(unseenSeverity([slowEntry], 0)).toBe("hint");
  });

  it("ignores a non-number data duration and uses the entry duration", () => {
    const fastEntry = entry({
      seq: 5,
      kind: "query",
      requestId: "r1",
      durationMs: 1,
      data: { sql: "SELECT 1", durationMs: "500" },
    });

    expect(unseenSeverity([fastEntry], 0)).toBeNull();
  });

  it("is null for a query with no duration at all", () => {
    const unknownDuration = entry({
      seq: 5,
      kind: "query",
      requestId: "r1",
      durationMs: null,
      data: { sql: "SELECT 1" },
    });

    expect(unseenSeverity([unknownDuration], 0)).toBeNull();
  });

  it("does not throw for queries whose sql is missing or not a string", () => {
    const odd = [undefined, 42, null].map((sql, index) =>
      entry({
        seq: index + 1,
        kind: "query",
        requestId: "r1",
        durationMs: 1,
        data: { sql },
      }),
    );

    expect(unseenSeverity(odd, 0)).toBeNull();
  });

  it("treats different sql shapes of one request as different", () => {
    const tables = ["User", "Member", "Invitation", "Session", "Account"];
    const queries = tables.map((table, index) =>
      entry({
        seq: index + 1,
        kind: "query",
        requestId: "r1",
        durationMs: 1,
        data: { sql: `SELECT * FROM "${table}"`, durationMs: 1 },
      }),
    );

    expect(unseenSeverity(queries, 0)).toBeNull();
  });
});

describe("unseenSeverity malformed events", () => {
  const eventWith = (subscribers: unknown) =>
    entry({
      seq: 5,
      kind: "event",
      data: { name: "x.y", rejected: null, subscribers },
    });

  it.each([
    ["a string", "error"],
    ["an object", { outcome: "error" }],
    ["null", null],
    ["a number", 7],
    ["an array of null and primitives", [null, 5, "error", undefined]],
  ])(
    "does not throw or count an error when subscribers is %s",
    (_label, subscribers) => {
      expect(() => unseenSeverity([eventWith(subscribers)], 0)).not.toThrow();
      expect(unseenSeverity([eventWith(subscribers)], 0)).toBeNull();
    },
  );

  it("still counts a failed subscriber next to malformed ones", () => {
    const mixed = eventWith([null, { id: "a", outcome: "error" }]);

    expect(unseenSeverity([mixed], 0)).toBe("error");
  });

  it("does not throw for a query entry without sql", () => {
    const noSql = entry({
      seq: 5,
      kind: "query",
      requestId: "r1",
      durationMs: 1,
      data: { durationMs: 1 },
    });

    expect(() => unseenSeverity([noSql], 0)).not.toThrow();
    expect(unseenSeverity([noSql], 0)).toBeNull();
  });
});
