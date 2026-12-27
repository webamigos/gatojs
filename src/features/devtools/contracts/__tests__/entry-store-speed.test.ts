import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { createEntryStore, filterEntries } from "../entry-store";

const START = Date.UTC(2026, 11, 11, 10);

const timed = (
  seq: number,
  second: number,
  overrides: Partial<DevtoolsEntry> = {},
): DevtoolsEntry => ({
  seq,
  at: new Date(START + second * 1000).toISOString(),
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
  ...overrides,
});

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

const seqs = (entries: DevtoolsEntry[]) => entries.map((item) => item.seq);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("text filter work", () => {
  const invite = timed(1, 1, {
    page: "/pl/users",
    data: { key: "users.invite" },
  });
  const rename = timed(2, 2, {
    kind: "event",
    page: "/pl/accounts",
    data: { name: "acme.rename" },
  });
  const upper = timed(3, 3, { data: { key: "USERS.BAN" } });

  it("does not serialize any entry for an empty text", () => {
    const stringify = vi.spyOn(JSON, "stringify");

    const everything = filterEntries([invite, rename, upper], {
      text: "",
      page: null,
    });
    const narrowed = filterEntries([invite, rename, upper], {
      kind: "command",
      text: "",
      page: "/users",
    });
    const calls = stringify.mock.calls.length;

    expect(calls).toBe(0);
    expect(everything).toEqual([invite, rename, upper]);
    expect(narrowed).toEqual([invite]);
  });

  it("finds the entries that contain the text users", () => {
    expect(
      filterEntries([invite, rename, upper], { text: "users", page: null }),
    ).toEqual([invite, upper]);
  });
});

describe("append to a full store", () => {
  const fullStore = () => {
    const store = createEntryStore({ maxEntries: 2000 });
    store.append(range(1, 2000).map((seq) => timed(seq, seq)));
    return store;
  };

  it("does not sort the stored entries for entries that arrive in order", () => {
    const store = fullStore();
    const sort = vi.spyOn(Array.prototype, "sort");
    const toSorted = vi.spyOn(Array.prototype, "toSorted");

    store.append([timed(2001, 2001)]);
    store.append([timed(2002, 2002), timed(2003, 2003)]);
    const sortedSizes = [...sort.mock.contexts, ...toSorted.mock.contexts].map(
      (items) => (items as unknown[]).length,
    );
    vi.restoreAllMocks();

    expect(sortedSizes.filter((size) => size > 2)).toEqual([]);
    const { entries } = store.snapshot();
    expect(entries).toHaveLength(2000);
    expect(entries[0].seq).toBe(4);
    expect(entries[1999].seq).toBe(2003);
  });

  it("puts a late entry between the stored ones by time", () => {
    const store = fullStore();

    store.append([timed(2001, 1000.5)]);

    const kept = seqs(store.snapshot().entries);
    expect(kept).toHaveLength(2000);
    expect(kept[0]).toBe(2);
    expect(kept.slice(997, 1002)).toEqual([999, 1000, 2001, 1001, 1002]);
    expect(kept[1999]).toBe(2000);
  });
});

describe("order of entries that arrive late", () => {
  const stored = () => {
    const store = createEntryStore({ maxEntries: 5 });
    store.append([timed(1, 10), timed(2, 20), timed(3, 30)]);
    return store;
  };

  it("orders a batch whose last entry is the late one", () => {
    const store = stored();

    store.append([timed(4, 40), timed(5, 15)]);

    expect(seqs(store.snapshot().entries)).toEqual([1, 5, 2, 3, 4]);
  });

  it("orders a batch whose first entry is the late one", () => {
    const store = stored();

    store.append([timed(4, 15), timed(5, 40)]);

    expect(seqs(store.snapshot().entries)).toEqual([1, 4, 2, 3, 5]);
  });

  it("orders a batch whose middle entry is the late one", () => {
    const store = stored();

    store.append([timed(4, 40), timed(5, 25), timed(6, 50)]);

    expect(seqs(store.snapshot().entries)).toEqual([2, 5, 3, 4, 6]);
  });

  it("orders a batch that is newer than the store but not sorted", () => {
    const store = stored();

    store.append([timed(4, 50), timed(5, 40)]);

    expect(seqs(store.snapshot().entries)).toEqual([1, 2, 3, 5, 4]);
  });

  it("puts a lower seq of the same moment before the stored one", () => {
    const store = createEntryStore({ maxEntries: 5 });
    store.append([timed(5, 10)]);

    store.append([timed(4, 10)]);
    store.append([timed(6, 10)]);

    expect(seqs(store.snapshot().entries)).toEqual([4, 5, 6]);
  });

  it("does not change the entries of an earlier snapshot", () => {
    const store = createEntryStore({ maxEntries: 3 });
    store.append([timed(1, 10), timed(2, 20)]);
    const earlier = store.snapshot().entries;

    store.append([timed(3, 30)]);
    store.append([timed(4, 40), timed(5, 15)]);

    expect(seqs(earlier)).toEqual([1, 2]);
    expect(seqs(store.snapshot().entries)).toEqual([2, 3, 4]);
  });

  test.prop([
    fc.array(fc.array(fc.integer({ min: 0, max: 20 }), { maxLength: 6 }), {
      maxLength: 10,
    }),
    fc.integer({ min: 1, max: 12 }),
  ])(
    "keeps the newest entries in time, then seq order over many appends",
    (batches, maxEntries) => {
      const store = createEntryStore({ maxEntries });
      const sent: DevtoolsEntry[] = [];

      for (const seconds of batches) {
        const batch = seconds.map((second, index) =>
          timed(sent.length + index + 1, second),
        );
        sent.push(...batch);
        store.append(batch);
      }

      const kept = store.snapshot().entries;
      expect(kept).toHaveLength(Math.min(maxEntries, sent.length));
      const isBefore = (a: DevtoolsEntry, b: DevtoolsEntry) =>
        a.at < b.at || (a.at === b.at && a.seq < b.seq);
      for (let index = 1; index < kept.length; index += 1) {
        expect(isBefore(kept[index - 1], kept[index])).toBe(true);
      }
      const dropped = sent.filter((item) => !kept.includes(item));
      expect(dropped.every((item) => isBefore(item, kept[0]))).toBe(true);
    },
  );
});
